import "server-only";
// Sincronización OCS Inventory → inventario del helpdesk.
//  - Empareja por hostname (único) y, si no, por serial.
//  - Equipos ya ligados: actualiza sus datos técnicos (nunca su estado, persona
//    ni empresa; un elemento dado de baja sigue de baja).
//  - Equipos nuevos: si una regla dice a qué empresa pertenecen, se crean en el
//    inventario; si no, quedan "por clasificar" para TI.
//  - Nunca borra nada.
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notify, staffIds } from "@/lib/notify/notify";
import type { OcsRule, OcsRuleField, Prisma } from "@/generated/prisma/client";
import { ocsConfigured, readOcsComputers, usableSerial, type OcsRow } from "./reader";

export const STALE_DAYS = 30; // sin reporte en OCS desde hace más de estos días

export const norm = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

function ruleValue(c: { tag: string | null; description: string | null; hostname: string; domain: string | null }, f: OcsRuleField) {
  return f === "TAG" ? c.tag : f === "DESCRIPCION" ? c.description : f === "HOSTNAME" ? c.hostname : c.domain;
}

export function ruleMatches(r: Pick<OcsRule, "field" | "op" | "value">, c: { tag: string | null; description: string | null; hostname: string; domain: string | null }) {
  const v = norm(ruleValue(c, r.field));
  const want = norm(r.value);
  if (!v || !want) return false;
  return r.op === "IGUAL" ? v === want : r.op === "EMPIEZA" ? v.startsWith(want) : v.includes(want);
}

export function assetTypeFor(chassis: string | null) {
  const c = norm(chassis);
  if (/notebook|laptop|portable|sub notebook|convertible|detachable|tablet/.test(c)) return "Computador portátil";
  if (/desktop|tower|mini|all in one|low profile|lunch box|space-saving|pizza/.test(c)) return "Computador de escritorio";
  return "Computador";
}

/** Texto en palabras sueltas, con espacios a los lados, para buscar frases completas. */
const asWords = (s: string | null | undefined) => ` ${norm(s).replace(/[^a-z0-9]+/g, " ").trim()} `;

type AreaLite = { id: string; name: string; keywords?: string | null };

/** Nombre y palabras clave del área, en el formato de asWords. */
function areaTerms(a: AreaLite) {
  return [a.name, ...(a.keywords ?? "").split(",")].map((k) => asWords(k)).filter((k) => k.trim().length >= 2);
}

const areaIn = (text: string, a: AreaLite) => areaTerms(a).some((k) => text.includes(k));

/**
 * Área de un equipo según su TAG y descripción. Primero busca un tramo del TAG
 * (separado por guiones) que sea exactamente un área; si no, un área que aparezca
 * en el texto. Solo responde si hay una única coincidencia.
 */
export function detectArea<T extends AreaLite>(areas: T[], comp: { tag: string | null; description: string | null }): T | null {
  const segments = [comp.tag, comp.description].flatMap((s) => (s ?? "").split(/[-|]/)).map(asWords).filter((s) => s.trim());
  const exact = areas.filter((a) => segments.some((s) => areaTerms(a).includes(s)));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const all = asWords([comp.tag, comp.description].filter(Boolean).join(" "));
  const loose = areas.filter((a) => areaIn(all, a));
  return loose.length === 1 ? loose[0] : null;
}

/** El TAG o la descripción dicen que el equipo está de baja o al final de su vida útil. */
export function retiredByOcs(comp: { tag: string | null; description: string | null }) {
  const t = asWords([comp.tag, comp.description].filter(Boolean).join(" "));
  return t.includes(" baja ") || t.includes(" fin de vida ");
}

/** Código de inventario a partir del hostname (solo caracteres permitidos). */
function tagFrom(hostname: string) {
  const t = hostname.toUpperCase().replace(/[^A-Z0-9._/-]/g, "-").replace(/^[^A-Z0-9]+/, "").slice(0, 36);
  return t || "EQUIPO";
}

type Comp = Prisma.OcsComputerGetPayload<object>;

/** Crea el elemento del inventario para un equipo de OCS y lo liga. */
export async function createAssetFromOcs(comp: Comp, companyId: string, areaId: string | null, actorId: string | null) {
  let assetTag = tagFrom(comp.hostname);
  for (let i = 2; await db.asset.findUnique({ where: { companyId_assetTag: { companyId, assetTag } }, select: { id: true } }); i++) {
    assetTag = `${tagFrom(comp.hostname).slice(0, 33)}-${i}`;
  }
  const hostTaken = await db.asset.findUnique({ where: { hostname: comp.hostname }, select: { id: true } });
  if (!areaId) {
    const areas = await db.area.findMany({ where: { companyId, active: true }, select: { id: true, name: true, keywords: true } });
    areaId = detectArea(areas, comp)?.id ?? null;
  }
  const retired = retiredByOcs(comp);
  return db.$transaction(async (tx) => {
    const a = await tx.asset.create({
      data: {
        companyId,
        areaId,
        assetTag,
        hostname: hostTaken ? null : comp.hostname,
        type: assetTypeFor(comp.chassis),
        brand: comp.manufacturer,
        model: comp.model,
        serialNumber: usableSerial(comp.serialNumber),
        status: retired ? "DADO_DE_BAJA" : "EN_BODEGA",
      },
    });
    await tx.assetEvent.create({
      data: { assetId: a.id, actorId, type: "CREADO", toValue: assetTag, note: retired ? "Desde OCS Inventory (dado de baja según el TAG)" : "Desde OCS Inventory" },
    });
    await tx.ocsComputer.update({ where: { id: comp.id }, data: { assetId: a.id, ignored: false } });
    return a;
  });
}

/** Busca un elemento ya registrado a mano que corresponda a este equipo. */
async function findExistingAsset(comp: Comp) {
  const byHost = await db.asset.findFirst({ where: { hostname: { equals: comp.hostname, mode: "insensitive" }, ocs: null } });
  if (byHost) return byHost;
  const serial = usableSerial(comp.serialNumber);
  if (serial) return db.asset.findFirst({ where: { serialNumber: { equals: serial, mode: "insensitive" }, ocs: null } });
  return null;
}

/** Copia al elemento los datos técnicos que vienen de OCS y deja constancia si cambian. */
async function refreshAsset(comp: Comp, assetId: string) {
  const a = await db.asset.findUnique({ where: { id: assetId } });
  if (!a) return false;
  const want: Partial<Record<"hostname" | "serialNumber" | "brand" | "model", string>> = {};
  if (comp.hostname !== a.hostname && !(await db.asset.findFirst({ where: { hostname: comp.hostname, id: { not: a.id } }, select: { id: true } }))) want.hostname = comp.hostname;
  const serial = usableSerial(comp.serialNumber);
  if (serial && serial !== a.serialNumber) want.serialNumber = serial;
  if (comp.manufacturer && comp.manufacturer !== a.brand) want.brand = comp.manufacturer;
  if (comp.model && comp.model !== a.model) want.model = comp.model;
  const keys = Object.keys(want) as (keyof typeof want)[];
  if (keys.length === 0) return false;
  const label = { hostname: "hostname", serialNumber: "serial", brand: "marca", model: "modelo" };
  await db.$transaction([
    db.asset.update({ where: { id: a.id }, data: want }),
    db.assetEvent.create({
      data: { assetId: a.id, actorId: null, type: "OCS", note: keys.map((k) => `${label[k]}: ${a[k] ?? "—"} → ${want[k]}`).join("; ") },
    }),
  ]);
  return true;
}

/** Si hay varios registros con el mismo hostname en OCS, se queda el que reportó más reciente. */
function dedupe(rows: OcsRow[]) {
  const by = new Map<string, OcsRow>();
  for (const r of rows) {
    const prev = by.get(r.hostname);
    if (!prev || (r.lastSeenAt?.getTime() ?? 0) > (prev.lastSeenAt?.getTime() ?? 0)) by.set(r.hostname, r);
  }
  return [...by.values()];
}

/** Guarda el equipo de OCS en la tabla espejo, reconociéndolo por ID de OCS o por hostname. */
async function upsertComputer(r: OcsRow): Promise<Comp> {
  const data = { ...r, syncedAt: new Date() };
  const [byId, byHost] = await Promise.all([
    db.ocsComputer.findUnique({ where: { ocsId: r.ocsId } }),
    db.ocsComputer.findUnique({ where: { hostname: r.hostname } }),
  ]);
  // El hostname es único: si otro registro viejo de OCS tenía este ID, se aparta.
  if (byId && byHost && byId.id !== byHost.id) {
    await db.ocsComputer.update({ where: { id: byId.id }, data: { ocsId: -byId.ocsId, hostname: `${byId.hostname}#${byId.ocsId}` } });
    return db.ocsComputer.update({ where: { id: byHost.id }, data });
  }
  const current = byHost ?? byId;
  if (current) return db.ocsComputer.update({ where: { id: current.id }, data });
  return db.ocsComputer.create({ data });
}

let running = false;

export type SyncResult = { ok: true; seen: number; created: number; linked: number; updated: number; pending: number } | { ok: false; error: string };

export async function syncOcs(trigger: string): Promise<SyncResult> {
  if (!ocsConfigured()) return { ok: false, error: "La conexión con OCS no está configurada en el archivo .env del servidor." };
  if (running) return { ok: false, error: "Ya hay una sincronización en curso. Espere un momento." };
  running = true;
  const run = await db.ocsSyncRun.create({ data: { trigger } });
  try {
    const rows = dedupe(await readOcsComputers());
    const rules = await db.ocsRule.findMany({
      where: { company: { active: true } },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    });
    let created = 0, linked = 0, updated = 0;
    const newPending: string[] = [];
    for (const r of rows) {
      const wasNew = !(await db.ocsComputer.findFirst({ where: { OR: [{ ocsId: r.ocsId }, { hostname: r.hostname }] }, select: { id: true } }));
      const comp = await upsertComputer(r);
      if (comp.assetId) {
        if (await refreshAsset(comp, comp.assetId)) updated++;
        continue;
      }
      if (comp.ignored) continue;
      const existing = await findExistingAsset(comp);
      if (existing) {
        await db.ocsComputer.update({ where: { id: comp.id }, data: { assetId: existing.id } });
        await refreshAsset(comp, existing.id);
        linked++;
        continue;
      }
      const rule = rules.find((x) => ruleMatches(x, comp));
      if (rule) {
        await createAssetFromOcs(comp, rule.companyId, rule.areaId, null);
        created++;
      } else if (wasNew) {
        newPending.push(comp.hostname);
      }
    }
    const pending = await db.ocsComputer.count({ where: { assetId: null, ignored: false } });
    await db.ocsSyncRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: true, seen: rows.length, created: created + linked, updated, pending } });
    if (newPending.length) {
      await notify(await staffIds(), {
        title: `${newPending.length} equipo(s) nuevo(s) de OCS por clasificar`,
        body: newPending.slice(0, 10).join(", ") + (newPending.length > 10 ? "…" : ""),
        link: "/inventario/ocs",
      });
    }
    return { ok: true, seen: rows.length, created, linked, updated, pending };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const hint = /ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH/.test(msg) ? " (no hay conexión con el servidor OCS)"
      : /ER_ACCESS_DENIED|Access denied/.test(msg) ? " (usuario o clave de OCS incorrectos, o el usuario no tiene permiso desde esta IP)"
      : /ER_BAD_DB_ERROR|Unknown database/.test(msg) ? " (revise OCS_DB_NAME)"
      : "";
    await db.ocsSyncRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), ok: false, error: (msg + hint).slice(0, 500) } });
    console.error("[ocs] sincronización fallida:", msg);
    return { ok: false, error: msg + hint };
  } finally {
    running = false;
  }
}

// --- Sugerencias de persona y área a partir de la descripción ----------------------

/** Personas y áreas de la empresa que coinciden con la descripción o el usuario de Windows del equipo. */
/** Usuario de Windows sin dominio: "TG\\jperez" o "jperez@dominio" → "jperez". */
const bareWinUser = (u: string | null | undefined) => norm(u?.split(/[\\/@]/).filter(Boolean).at(u.includes("@") ? 0 : -1));

type CompText = { description: string | null; tag: string | null; lastUser: string | null };

/** Qué tan seguro es que el equipo sea de esa persona: 3 usuario de Windows, 2 nombre y apellido en el TAG, 1 un solo nombre. */
function personMatch(u: { name: string; windowsUser: string | null }, comp: CompText) {
  // En OCS de la organización el TAG lleva "PERSONA-CARGO-ÁREA-EMPRESA-SEDE-ESTADO"; se usa junto con la descripción.
  const desc = norm([comp.tag, comp.description].filter(Boolean).join(" ").replace(/[-_/()]+/g, " "));
  const words = new Set(desc.split(/[^a-z0-9]+/).filter(Boolean));
  const winUser = bareWinUser(comp.lastUser);
  if (winUser && u.windowsUser && bareWinUser(u.windowsUser) === winUser) return { score: 3, why: `usuario de Windows «${comp.lastUser}»` };
  const parts = norm(u.name).split(" ").filter((p) => p.length >= 3);
  const hits = parts.filter((p) => words.has(p)).length;
  return hits >= 2 || (hits === 1 && parts.length === 1) ? { score: hits >= 2 ? 2 : 1, why: "nombre en el TAG o la descripción" } : null;
}

/** Equipos de OCS sin dueño que parecen ser de cada persona (para la página de usuarios). */
export async function computersForUsers(users: { id: string; name: string; windowsUser: string | null; companyIds: string[] }[]) {
  const out = new Map<string, { id: string; assetTag: string; type: string; why: string }[]>();
  if (!users.length) return out;
  const assets = await db.asset.findMany({
    where: { assignedToId: null, parentId: null, status: { not: "DADO_DE_BAJA" }, ocs: { isNot: null }, companyId: { in: [...new Set(users.flatMap((u) => u.companyIds))] } },
    select: { id: true, assetTag: true, type: true, companyId: true, ocs: { select: { description: true, tag: true, lastUser: true } } },
  });
  for (const u of users) {
    const hits = assets
      .filter((a) => u.companyIds.includes(a.companyId) && a.ocs)
      .map((a) => ({ a, m: personMatch(u, a.ocs!) }))
      .filter((x) => x.m && x.m.score >= 2)
      .sort((x, y) => y.m!.score - x.m!.score)
      .slice(0, 5)
      .map(({ a, m }) => ({ id: a.id, assetTag: a.assetTag, type: a.type, why: m!.why }));
    if (hits.length) out.set(u.id, hits);
  }
  return out;
}

export async function suggestionsFor(companyId: string, comp: CompText) {
  const desc = norm([comp.tag, comp.description].filter(Boolean).join(" ").replace(/[-_/()]+/g, " "));
  const [users, areas] = await Promise.all([
    db.user.findMany({
      where: { active: true, memberships: { some: { companyId } } },
      select: { id: true, name: true, windowsUser: true, areaId: true },
    }),
    db.area.findMany({ where: { companyId, active: true }, select: { id: true, name: true, keywords: true } }),
  ]);
  const people = users
    .map((u) => {
      const m = personMatch(u, comp);
      return m ? { ...u, ...m } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const found = detectArea(areas, comp);
  const text = asWords(desc);
  const areaHits = found ? [found] : areas.filter((a) => areaIn(text, a));
  // Si la persona sugerida tiene área, también se sugiere.
  for (const p of people) {
    const a = areas.find((x) => x.id === p.areaId);
    if (a && !areaHits.some((x) => x.id === a.id)) areaHits.push(a);
  }
  return { people, areas: areaHits };
}

/** Marca de tiempo de la última sincronización y su resultado. */
export async function lastSyncRun() {
  return db.ocsSyncRun.findFirst({ orderBy: { startedAt: "desc" } });
}

export async function auditSync(actorId: string, result: SyncResult) {
  await audit({ action: "ocs.sync", actorId, detail: result });
}

/** Fecha antes de la cual un equipo se considera "sin reporte". */
export function staleCutoff() {
  return new Date(Date.now() - STALE_DAYS * 86400_000);
}

/** Días completos desde una fecha. */
export function daysSince(d: Date) {
  return Math.floor((Date.now() - d.getTime()) / 86400_000);
}
