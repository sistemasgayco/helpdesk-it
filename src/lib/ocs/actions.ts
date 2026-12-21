"use server";
// Acciones de OCS Inventory y áreas. Solo personal de TI.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { isStaff, requireUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/auth/actions";
import type { OcsRuleField, OcsRuleOp } from "@/generated/prisma/client";
import { auditSync, createAssetFromOcs, ruleMatches, syncOcs } from "./sync";

function str(fd: FormData, name: string, max = 200): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

async function requireStaff() {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/panel?sin-permiso=1");
  return s.user;
}

/** Área válida de esa empresa (o null si no se eligió). Devuelve "invalid" si no corresponde. */
async function areaOf(companyId: string, areaId: string) {
  if (!areaId) return null;
  const a = await db.area.findFirst({ where: { id: areaId, companyId, active: true }, select: { id: true } });
  return a ? a.id : ("invalid" as const);
}

export async function syncNowAction(): Promise<FormState> {
  const user = await requireStaff();
  const r = await syncOcs(user.name);
  await auditSync(user.id, r);
  revalidatePath("/inventario/ocs");
  revalidatePath("/inventario");
  if (!r.ok) return { error: `No se pudo sincronizar: ${r.error}` };
  return { ok: `Sincronizado: ${r.seen} equipos en OCS · ${r.created} nuevos en el inventario · ${r.linked} ligados a elementos existentes · ${r.updated} con datos actualizados · ${r.pending} por clasificar.` };
}

export async function classifyComputerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const comp = await db.ocsComputer.findUnique({ where: { id: str(fd, "computerId", 40) } });
  if (!comp) return { error: "Equipo no encontrado." };
  if (comp.assetId) return { error: "Ese equipo ya está en el inventario." };
  const companyId = str(fd, "companyId", 40);
  if (!(await db.company.findFirst({ where: { id: companyId, active: true }, select: { id: true } }))) return { error: "Elija la empresa." };
  const areaId = await areaOf(companyId, str(fd, "areaId", 40));
  if (areaId === "invalid") return { error: "El área no es de esa empresa." };
  const a = await createAssetFromOcs(comp, companyId, areaId, user.id);
  await audit({ action: "ocs.classified", actorId: user.id, companyId, targetId: a.id, detail: { hostname: comp.hostname } });
  revalidatePath("/inventario/ocs");
  return { ok: `${comp.hostname} agregado al inventario como ${a.assetTag}.` };
}

export async function ignoreComputerAction(fd: FormData) {
  const user = await requireStaff();
  const comp = await db.ocsComputer.findUnique({ where: { id: str(fd, "computerId", 40) } });
  if (comp && !comp.assetId) {
    await db.ocsComputer.update({ where: { id: comp.id }, data: { ignored: !comp.ignored } });
    await audit({ action: "ocs.classified", actorId: user.id, detail: { hostname: comp.hostname, ignored: !comp.ignored } });
  }
  revalidatePath("/inventario/ocs");
}

const FIELDS: OcsRuleField[] = ["TAG", "DESCRIPCION", "HOSTNAME", "DOMINIO"];
const OPS: OcsRuleOp[] = ["IGUAL", "CONTIENE", "EMPIEZA"];

export async function createRuleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const field = str(fd, "field", 20) as OcsRuleField;
  const op = str(fd, "op", 20) as OcsRuleOp;
  const value = str(fd, "value", 100);
  const companyId = str(fd, "companyId", 40);
  const priority = Math.min(999, Math.max(1, Number(str(fd, "priority", 4)) || 100));
  if (!FIELDS.includes(field) || !OPS.includes(op)) return { error: "Regla no válida." };
  if (value.length < 2) return { error: "Escriba el texto que debe coincidir." };
  if (!(await db.company.findFirst({ where: { id: companyId, active: true }, select: { id: true } }))) return { error: "Elija la empresa." };
  const areaId = await areaOf(companyId, str(fd, "areaId", 40));
  if (areaId === "invalid") return { error: "El área no es de esa empresa." };
  await db.ocsRule.create({ data: { field, op, value, companyId, areaId, priority } });
  await audit({ action: "ocs.rule", actorId: user.id, companyId, detail: { field, op, value, areaId, priority } });
  revalidatePath("/inventario/ocs");
  return { ok: "Regla creada. Use «Aplicar reglas» para clasificar los equipos pendientes." };
}

export async function deleteRuleAction(fd: FormData) {
  const user = await requireStaff();
  const id = str(fd, "ruleId", 40);
  const { count } = await db.ocsRule.deleteMany({ where: { id } });
  if (count) await audit({ action: "ocs.rule", actorId: user.id, detail: { deleted: id } });
  revalidatePath("/inventario/ocs");
}

/** Aplica las reglas a los equipos que están por clasificar (sin esperar a la próxima sincronización). */
export async function applyRulesAction(): Promise<FormState> {
  const user = await requireStaff();
  const [rules, pending] = await Promise.all([
    db.ocsRule.findMany({ where: { company: { active: true } }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }] }),
    db.ocsComputer.findMany({ where: { assetId: null, ignored: false } }),
  ]);
  let n = 0;
  for (const c of pending) {
    const r = rules.find((x) => ruleMatches(x, c));
    if (r) {
      await createAssetFromOcs(c, r.companyId, r.areaId, user.id);
      n++;
    }
  }
  await audit({ action: "ocs.classified", actorId: user.id, detail: { byRules: n } });
  revalidatePath("/inventario/ocs");
  return { ok: n ? `${n} equipo(s) agregado(s) al inventario según las reglas.` : "Ningún equipo pendiente cumple las reglas." };
}

// --- Áreas ------------------------------------------------------------------------------

/** Palabras clave del área: separadas por comas, sin repetir. */
function keywordsOf(fd: FormData) {
  const list = [...new Set(str(fd, "keywords", 500).split(",").map((k) => k.trim().replace(/\s+/g, " ")).filter((k) => k.length >= 2))];
  return list.length ? list.join(", ") : null;
}

export async function createAreaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const companyId = str(fd, "companyId", 40);
  const name = str(fd, "name", 80);
  if (name.length < 2) return { error: "Escriba el nombre del área." };
  if (!(await db.company.findFirst({ where: { id: companyId, active: true }, select: { id: true } }))) return { error: "Elija la empresa." };
  if (await db.area.findFirst({ where: { companyId, name: { equals: name, mode: "insensitive" } } })) return { error: "Esa empresa ya tiene un área con ese nombre." };
  await db.area.create({ data: { companyId, name, keywords: keywordsOf(fd) } });
  await audit({ action: "area.changed", actorId: user.id, companyId, detail: { created: name } });
  revalidatePath("/inventario/areas");
  return { ok: `Área «${name}» creada.` };
}

export async function updateAreaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const area = await db.area.findUnique({ where: { id: str(fd, "areaId", 40) } });
  if (!area) return { error: "Área no encontrada." };
  const name = str(fd, "name", 80);
  const active = fd.get("active") === "on";
  if (name.length < 2) return { error: "Escriba el nombre del área." };
  if (await db.area.findFirst({ where: { companyId: area.companyId, id: { not: area.id }, name: { equals: name, mode: "insensitive" } } })) return { error: "Ya existe otra área con ese nombre." };
  await db.area.update({ where: { id: area.id }, data: { name, active, keywords: keywordsOf(fd) } });
  await audit({ action: "area.changed", actorId: user.id, companyId: area.companyId, targetId: area.id, detail: { name, active } });
  revalidatePath("/inventario/areas");
  return { ok: "Área guardada." };
}

export async function setAssetAreaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const asset = await db.asset.findUnique({ where: { id: str(fd, "assetId", 40) }, include: { area: { select: { name: true } } } });
  if (!asset) return { error: "Elemento no encontrado." };
  const areaId = await areaOf(asset.companyId, str(fd, "areaId", 40));
  if (areaId === "invalid") return { error: "El área no es de la empresa del elemento." };
  if (areaId === asset.areaId) return { ok: "No hubo cambios." };
  const to = areaId ? (await db.area.findUnique({ where: { id: areaId }, select: { name: true } }))?.name ?? null : null;
  await db.$transaction([
    db.asset.update({ where: { id: asset.id }, data: { areaId } }),
    db.asset.updateMany({ where: { parentId: asset.id }, data: { areaId } }), // sus elementos van al mismo área
    db.assetEvent.create({ data: { assetId: asset.id, actorId: user.id, type: "EDITADO", note: `Área: ${asset.area?.name ?? "—"} → ${to ?? "—"}` } }),
  ]);
  revalidatePath(`/inventario/${asset.id}`);
  return { ok: "Área actualizada." };
}
