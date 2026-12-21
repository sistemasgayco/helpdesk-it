"use server";
// Inventario tecnológico. Solo el personal de TI registra, edita, asigna o
// devuelve elementos; cada movimiento queda en el historial del elemento.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { isStaff, requireUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/auth/actions";
import type { AssetStatus } from "@/generated/prisma/client";
import { ASSET_STATUS_LABEL, assetLabel, parseAssetStatus } from "./labels";
import { discardFiles, filesFrom, storeFiles, validateFiles } from "@/lib/files";

function str(fd: FormData, name: string, max = 200): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

async function requireStaff() {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/panel?sin-permiso=1");
  return s.user;
}

function parseDate(v: string): Date | null | "invalid" {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "invalid";
  const d = new Date(`${v}T12:00:00-05:00`);
  return isNaN(d.getTime()) ? "invalid" : d;
}

function parseMoney(v: string): number | null | "invalid" {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n < 1e12 ? Math.round(n * 100) / 100 : "invalid";
}

/** Persona que puede tener un elemento de esa empresa: usuario de la empresa o personal de TI. */
async function validHolder(userId: string, companyId: string) {
  return db.user.findFirst({
    where: { id: userId, active: true, OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId } } }] },
    select: { id: true, name: true },
  });
}

type AssetFields = {
  assetTag: string; type: string; hostname: string | null; brand: string | null; model: string | null; serialNumber: string | null;
  location: string | null; supplier: string | null; purchaseDate: Date | null; warrantyUntil: Date | null; cost: number | null; notes: string | null;
  invoiceNumber: string | null; warrantyStart: Date | null;
};

function readFields(fd: FormData): AssetFields | { error: string } {
  const assetTag = str(fd, "assetTag", 40).toUpperCase();
  const type = str(fd, "type", 60);
  const hostname = str(fd, "hostname", 63).toUpperCase() || null;
  if (hostname && !/^[A-Z0-9][A-Z0-9._-]{0,62}$/.test(hostname)) return { error: "Hostname no válido (letras, números, guion y punto)." };
  const purchaseDate = parseDate(str(fd, "purchaseDate", 10));
  const warrantyUntil = parseDate(str(fd, "warrantyUntil", 10));
  const warrantyStart = parseDate(str(fd, "warrantyStart", 10));
  const cost = parseMoney(str(fd, "cost", 20));
  if (!/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(assetTag)) return { error: "Código de inventario no válido (letras, números, - . / _)." };
  if (type.length < 2) return { error: "Indique el tipo de elemento." };
  if (purchaseDate === "invalid" || warrantyUntil === "invalid" || warrantyStart === "invalid") return { error: "Fecha no válida." };
  if (warrantyStart && warrantyUntil && warrantyStart > warrantyUntil) return { error: "La garantía no puede terminar antes de empezar." };
  if (cost === "invalid") return { error: "Costo no válido." };
  return {
    assetTag, type, hostname,
    brand: str(fd, "brand", 60) || null,
    model: str(fd, "model", 80) || null,
    serialNumber: str(fd, "serialNumber", 80) || null,
    location: str(fd, "location", 120) || null,
    supplier: str(fd, "supplier", 120) || null,
    purchaseDate, warrantyUntil, warrantyStart, cost,
    invoiceNumber: str(fd, "invoiceNumber", 60) || null,
    notes: str(fd, "notes", 2000) || null,
  };
}

export async function createAssetAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const companyId = str(fd, "companyId", 40);
  if (!(await db.company.findFirst({ where: { id: companyId, active: true }, select: { id: true } }))) return { error: "Elija una empresa activa." };
  const f = readFields(fd);
  if ("error" in f) return f;
  if (await db.asset.findUnique({ where: { companyId_assetTag: { companyId, assetTag: f.assetTag } }, select: { id: true } })) {
    return { error: `Ya existe un elemento con el código ${f.assetTag} en esta empresa.` };
  }
  if (f.hostname && (await db.asset.findUnique({ where: { hostname: f.hostname }, select: { id: true } }))) {
    return { error: `Ya existe otro elemento con el hostname ${f.hostname}: el hostname no se puede repetir.` };
  }

  // Compra de la que proviene (opcional): debe ser de la misma empresa y estar comprada o recibida.
  const purchaseRequestId = str(fd, "purchaseRequestId", 40) || null;
  if (purchaseRequestId && !(await db.purchaseRequest.findFirst({ where: { id: purchaseRequestId, companyId, status: { in: ["COMPRADA", "RECIBIDA"] } } }))) {
    return { error: "La compra indicada no es válida para esta empresa." };
  }

  const holderId = str(fd, "assignedToId", 40) || null;
  const holder = holderId ? await validHolder(holderId, companyId) : null;
  if (holderId && !holder) return { error: "Esa persona no pertenece a la empresa." };

  const asset = await db.$transaction(async (tx) => {
    const a = await tx.asset.create({
      data: { ...f, companyId, purchaseRequestId, assignedToId: holder?.id ?? null, status: holder ? "EN_USO" : "EN_BODEGA" },
    });
    await tx.assetEvent.create({ data: { assetId: a.id, actorId: user.id, type: "CREADO", toValue: f.assetTag } });
    if (holder) await tx.assetEvent.create({ data: { assetId: a.id, actorId: user.id, type: "ASIGNADO", toValue: holder.name } });
    return a;
  });
  await audit({ action: "asset.created", actorId: user.id, companyId, targetId: asset.id, detail: { assetTag: f.assetTag, holderId } });
  if (purchaseRequestId) {
    revalidatePath(`/compras/${purchaseRequestId}`);
    return { ok: `Elemento ${f.assetTag} registrado en el inventario.` };
  }
  redirect(`/inventario/${asset.id}`);
}

export async function updateAssetAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const asset = await db.asset.findUnique({ where: { id: str(fd, "assetId", 40) } });
  if (!asset) return { error: "Elemento no encontrado." };
  const f = readFields(fd);
  if ("error" in f) return f;
  if (f.assetTag !== asset.assetTag && (await db.asset.findUnique({ where: { companyId_assetTag: { companyId: asset.companyId, assetTag: f.assetTag } } }))) {
    return { error: `Ya existe otro elemento con el código ${f.assetTag}.` };
  }
  if (f.hostname && f.hostname !== asset.hostname && (await db.asset.findFirst({ where: { hostname: f.hostname, id: { not: asset.id } }, select: { id: true } }))) {
    return { error: `Ya existe otro elemento con el hostname ${f.hostname}: el hostname no se puede repetir.` };
  }
  const changed = (Object.keys(f) as (keyof AssetFields)[]).filter((k) => String(f[k] ?? "") !== String(asset[k] ?? ""));
  if (changed.length === 0) return { ok: "No hubo cambios." };
  await db.$transaction([
    db.asset.update({ where: { id: asset.id }, data: f }),
    db.assetEvent.create({ data: { assetId: asset.id, actorId: user.id, type: "EDITADO", note: `Campos: ${changed.join(", ")}` } }),
  ]);
  await audit({ action: "asset.updated", actorId: user.id, companyId: asset.companyId, targetId: asset.id, detail: { changed } });
  revalidatePath(`/inventario/${asset.id}`);
  return { ok: "Elemento actualizado." };
}

const COMPONENT_LOCKED = (p: { assetTag: string }) =>
  `Este elemento es parte del equipo ${p.assetTag}: se asigna y se devuelve junto con él. Para manejarlo por separado, quítelo primero del equipo.`;

export async function assignAssetAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const asset = await db.asset.findUnique({
    where: { id: str(fd, "assetId", 40) },
    include: { assignedTo: { select: { name: true } }, parent: { select: { assetTag: true } }, components: { select: { id: true, assignedTo: { select: { name: true } } } } },
  });
  if (!asset) return { error: "Elemento no encontrado." };
  if (asset.parent) return { error: COMPONENT_LOCKED(asset.parent) };
  if (asset.status === "DADO_DE_BAJA") return { error: "El elemento está dado de baja." };
  const holder = await validHolder(str(fd, "userId", 40), asset.companyId);
  if (!holder) return { error: "Esa persona no pertenece a la empresa del elemento." };
  if (holder.id === asset.assignedToId) return { error: "Ya lo tiene asignado." };
  const note = str(fd, "note", 500) || null;
  await db.$transaction([
    db.asset.update({ where: { id: asset.id }, data: { assignedToId: holder.id, status: "EN_USO" } }),
    db.assetEvent.create({ data: { assetId: asset.id, actorId: user.id, type: "ASIGNADO", fromValue: asset.assignedTo?.name ?? null, toValue: holder.name, note } }),
    // Los elementos del equipo (monitor, teclado…) van con él.
    db.asset.updateMany({ where: { parentId: asset.id }, data: { assignedToId: holder.id, status: "EN_USO" } }),
    db.assetEvent.createMany({
      data: asset.components.map((c) => ({ assetId: c.id, actorId: user.id, type: "ASIGNADO" as const, fromValue: c.assignedTo?.name ?? null, toValue: holder.name, note: `Junto con el equipo ${asset.assetTag}` })),
    }),
  ]);
  await audit({ action: "asset.assigned", actorId: user.id, companyId: asset.companyId, targetId: asset.id, detail: { to: holder.id } });
  revalidatePath(`/inventario/${asset.id}`);
  revalidatePath("/admin/usuarios");
  return { ok: `Asignado a ${holder.name}.` };
}

export async function returnAssetAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const asset = await db.asset.findUnique({
    where: { id: str(fd, "assetId", 40) },
    include: { assignedTo: { select: { name: true } }, parent: { select: { assetTag: true } }, components: { select: { id: true, assignedTo: { select: { name: true } } } } },
  });
  if (asset?.parent) return { error: COMPONENT_LOCKED(asset.parent) };
  if (!asset?.assignedToId) return { error: "El elemento no está asignado." };
  const to: AssetStatus = parseAssetStatus(str(fd, "status", 20)) ?? "EN_BODEGA";
  if (to === "EN_USO") return { error: "Elija a dónde vuelve el elemento." };
  const note = str(fd, "note", 500) || null;
  await db.$transaction([
    db.asset.update({ where: { id: asset.id }, data: { assignedToId: null, status: to } }),
    db.assetEvent.create({ data: { assetId: asset.id, actorId: user.id, type: "DEVUELTO", fromValue: asset.assignedTo?.name ?? null, toValue: ASSET_STATUS_LABEL[to], note } }),
    db.asset.updateMany({ where: { parentId: asset.id }, data: { assignedToId: null, status: to } }),
    db.assetEvent.createMany({
      data: asset.components.map((c) => ({ assetId: c.id, actorId: user.id, type: "DEVUELTO" as const, fromValue: c.assignedTo?.name ?? null, toValue: ASSET_STATUS_LABEL[to], note: `Junto con el equipo ${asset.assetTag}` })),
    }),
  ]);
  await audit({ action: "asset.returned", actorId: user.id, companyId: asset.companyId, targetId: asset.id, detail: { status: to } });
  revalidatePath(`/inventario/${asset.id}`);
  return { ok: "Devolución registrada." };
}

export async function changeAssetStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const asset = await db.asset.findUnique({
    where: { id: str(fd, "assetId", 40) },
    include: { parent: { select: { assetTag: true } }, components: { select: { id: true, assetTag: true, type: true, brand: true, model: true } } },
  });
  if (!asset) return { error: "Elemento no encontrado." };
  if (asset.parent) return { error: COMPONENT_LOCKED(asset.parent) };
  const to = parseAssetStatus(str(fd, "status", 20));
  if (!to || to === asset.status) return { error: "Elija un estado diferente." };
  if (to === "EN_USO" && !asset.assignedToId) return { error: "Para ponerlo «En uso», asígnelo a una persona." };
  if (to === "DADO_DE_BAJA" && asset.assignedToId) return { error: "Primero registre la devolución del elemento." };
  const note = str(fd, "note", 500) || null;
  await db.$transaction([
    db.asset.update({ where: { id: asset.id }, data: { status: to } }),
    db.assetEvent.create({ data: { assetId: asset.id, actorId: user.id, type: "ESTADO", fromValue: ASSET_STATUS_LABEL[asset.status], toValue: ASSET_STATUS_LABEL[to], note } }),
    // Un equipo dado de baja suelta sus elementos (monitor, teclado…), que quedan en su estado actual.
    ...(to === "DADO_DE_BAJA" && asset.components.length
      ? [
          db.asset.updateMany({ where: { parentId: asset.id }, data: { parentId: null } }),
          db.assetEvent.createMany({ data: asset.components.map((c) => ({ assetId: c.id, actorId: user.id, type: "COMPONENTE" as const, fromValue: asset.assetTag, note: "El equipo se dio de baja" })) }),
          db.assetEvent.create({ data: { assetId: asset.id, actorId: user.id, type: "COMPONENTE", fromValue: asset.components.map(assetLabel).join(", "), note: "Se soltaron sus elementos al darlo de baja" } }),
        ]
      : []),
  ]);
  await audit({ action: "asset.updated", actorId: user.id, companyId: asset.companyId, targetId: asset.id, detail: { status: to } });
  revalidatePath(`/inventario/${asset.id}`);
  return { ok: "Estado actualizado." };
}

// --- Elementos de un equipo (monitor, teclado, mouse…) ----------------------------------

/** Código para un elemento nuevo de un equipo: <código del equipo>-<tipo><n>. */
async function componentTag(companyId: string, parentTag: string, type: string) {
  const abbr = type.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "ELE";
  const base = parentTag.slice(0, 32);
  for (let i = 1; i < 100; i++) {
    const tag = `${base}-${abbr}${i}`;
    if (!(await db.asset.findUnique({ where: { companyId_assetTag: { companyId, assetTag: tag } }, select: { id: true } }))) return tag;
  }
  return `${base}-${abbr}${Date.now() % 100000}`;
}

/** Asocia a un equipo un elemento ya registrado o uno nuevo. Toma la persona y el área del equipo. */
export async function addComponentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const parent = await db.asset.findUnique({ where: { id: str(fd, "parentId", 40) }, include: { assignedTo: { select: { name: true } } } });
  if (!parent) return { error: "Equipo no encontrado." };
  if (parent.parentId) return { error: "Este elemento ya es parte de otro equipo: no puede tener elementos propios." };
  if (parent.status === "DADO_DE_BAJA") return { error: "El equipo está dado de baja." };
  const follow = { assignedToId: parent.assignedToId, status: parent.assignedToId ? ("EN_USO" as const) : undefined, areaId: parent.areaId ?? undefined };

  const existingId = str(fd, "componentId", 40);
  if (existingId) {
    const c = await db.asset.findUnique({ where: { id: existingId }, include: { assignedTo: { select: { name: true } }, _count: { select: { components: true } } } });
    if (!c || c.id === parent.id || c.companyId !== parent.companyId) return { error: "Elija un elemento de la misma empresa." };
    if (c.parentId) return { error: "Ese elemento ya es parte de otro equipo." };
    if (c._count.components) return { error: "Ese elemento tiene sus propios elementos: no se puede asociar a otro equipo." };
    if (c.status === "DADO_DE_BAJA") return { error: "Ese elemento está dado de baja." };
    if (c.assignedToId && c.assignedToId !== parent.assignedToId) {
      return { error: `Ese elemento lo tiene ${c.assignedTo?.name}. Registre primero su devolución.` };
    }
    const status = follow.status ?? (c.status === "EN_USO" ? "EN_BODEGA" : c.status);
    await db.$transaction([
      db.asset.update({ where: { id: c.id }, data: { parentId: parent.id, assignedToId: follow.assignedToId, status, areaId: follow.areaId } }),
      db.assetEvent.create({ data: { assetId: c.id, actorId: user.id, type: "COMPONENTE", toValue: parent.assetTag } }),
      db.assetEvent.create({ data: { assetId: parent.id, actorId: user.id, type: "COMPONENTE", toValue: assetLabel(c) } }),
      ...(follow.assignedToId && c.assignedToId !== follow.assignedToId
        ? [db.assetEvent.create({ data: { assetId: c.id, actorId: user.id, type: "ASIGNADO" as const, toValue: parent.assignedTo?.name ?? null, note: `Junto con el equipo ${parent.assetTag}` } })]
        : []),
    ]);
    await audit({ action: "asset.updated", actorId: user.id, companyId: parent.companyId, targetId: c.id, detail: { parentId: parent.id } });
    revalidatePath(`/inventario/${parent.id}`);
    return { ok: `${assetLabel(c)} asociado al equipo.` };
  }

  const type = str(fd, "type", 60);
  if (type.length < 2) return { error: "Indique qué elemento es (monitor, teclado, mouse…)." };
  let assetTag = str(fd, "assetTag", 40).toUpperCase();
  if (assetTag && !/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(assetTag)) return { error: "Código de inventario no válido (letras, números, - . / _)." };
  if (assetTag && (await db.asset.findUnique({ where: { companyId_assetTag: { companyId: parent.companyId, assetTag } }, select: { id: true } }))) {
    return { error: `Ya existe un elemento con el código ${assetTag} en esta empresa.` };
  }
  if (!assetTag) assetTag = await componentTag(parent.companyId, parent.assetTag, type);
  const data = {
    companyId: parent.companyId, parentId: parent.id, assetTag, type,
    brand: str(fd, "brand", 60) || null, model: str(fd, "model", 80) || null, serialNumber: str(fd, "serialNumber", 80) || null,
    assignedToId: follow.assignedToId, status: (follow.status ?? "EN_BODEGA") as AssetStatus, areaId: parent.areaId, location: parent.location,
  };
  const c = await db.$transaction(async (tx) => {
    const a = await tx.asset.create({ data });
    await tx.assetEvent.create({ data: { assetId: a.id, actorId: user.id, type: "CREADO", toValue: assetTag, note: `Como parte del equipo ${parent.assetTag}` } });
    if (follow.assignedToId) await tx.assetEvent.create({ data: { assetId: a.id, actorId: user.id, type: "ASIGNADO", toValue: parent.assignedTo?.name ?? null, note: `Junto con el equipo ${parent.assetTag}` } });
    await tx.assetEvent.create({ data: { assetId: parent.id, actorId: user.id, type: "COMPONENTE", toValue: assetLabel(a) } });
    return a;
  });
  await audit({ action: "asset.created", actorId: user.id, companyId: parent.companyId, targetId: c.id, detail: { assetTag, parentId: parent.id } });
  revalidatePath(`/inventario/${parent.id}`);
  return { ok: `${type} ${assetTag} agregado al equipo.` };
}

/** Quita un elemento de su equipo. Puede seguir con la misma persona o volver a bodega, reparación o baja. */
export async function removeComponentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const c = await db.asset.findUnique({ where: { id: str(fd, "componentId", 40) }, include: { parent: true, assignedTo: { select: { name: true } } } });
  if (!c?.parent) return { error: "Ese elemento no es parte de ningún equipo." };
  const keep = str(fd, "status", 20) === "CONSERVAR";
  const to = keep ? null : parseAssetStatus(str(fd, "status", 20));
  if (!keep && (!to || to === "EN_USO")) return { error: "Elija dónde queda el elemento." };
  if (keep && !c.assignedToId) return { error: "El elemento no lo tiene nadie: elija dónde queda." };
  const note = str(fd, "note", 500) || null;
  await db.$transaction([
    db.asset.update({ where: { id: c.id }, data: { parentId: null, ...(to ? { assignedToId: null, status: to } : {}) } }),
    db.assetEvent.create({ data: { assetId: c.id, actorId: user.id, type: "COMPONENTE", fromValue: c.parent.assetTag, note } }),
    db.assetEvent.create({ data: { assetId: c.parent.id, actorId: user.id, type: "COMPONENTE", fromValue: assetLabel(c), note } }),
    ...(to && c.assignedToId
      ? [db.assetEvent.create({ data: { assetId: c.id, actorId: user.id, type: "DEVUELTO" as const, fromValue: c.assignedTo?.name ?? null, toValue: ASSET_STATUS_LABEL[to] } })]
      : to && to !== c.status
        ? [db.assetEvent.create({ data: { assetId: c.id, actorId: user.id, type: "ESTADO" as const, fromValue: ASSET_STATUS_LABEL[c.status], toValue: ASSET_STATUS_LABEL[to] } })]
        : []),
  ]);
  await audit({ action: "asset.updated", actorId: user.id, companyId: c.companyId, targetId: c.id, detail: { removedFrom: c.parent.id, status: to ?? "CONSERVAR" } });
  revalidatePath(`/inventario/${c.parent.id}`);
  return { ok: `${assetLabel(c)} quitado del equipo.` };
}

// --- Factura de compra ------------------------------------------------------------------

/** Adjunta la factura (PDF o imagen) a un elemento del inventario. */
export async function attachInvoiceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const asset = await db.asset.findUnique({ where: { id: str(fd, "assetId", 40) }, select: { id: true, companyId: true } });
  if (!asset) return { error: "Elemento no encontrado." };
  const files = filesFrom(fd, "files");
  if (files.length === 0) return { error: "Elija el archivo de la factura." };
  const v = await validateFiles(files);
  if ("error" in v) return v;
  const stored = await storeFiles(v.ok);
  try {
    await db.$transaction([
      db.attachment.createMany({ data: stored.map((f) => ({ ...f, assetId: asset.id, kind: "FACTURA" as const, uploadedById: user.id })) }),
      db.assetEvent.create({ data: { assetId: asset.id, actorId: user.id, type: "EDITADO", note: `Factura adjunta: ${stored.map((f) => f.fileName).join(", ")}` } }),
    ]);
  } catch (e) {
    await discardFiles(stored);
    throw e;
  }
  await audit({ action: "asset.updated", actorId: user.id, companyId: asset.companyId, targetId: asset.id, detail: { invoiceFiles: stored.length } });
  revalidatePath(`/inventario/${asset.id}`);
  return { ok: stored.length > 1 ? `${stored.length} archivos adjuntos.` : "Factura adjunta." };
}
