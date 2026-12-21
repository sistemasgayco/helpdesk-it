import "server-only";
// Cálculo de indicadores (KPI y ANS) para informes y panel. Los datos se
// agrupan en memoria: el volumen de una mesa de ayuda interna es pequeño.
import { db } from "@/lib/db";
import { businessMinutesBetween } from "@/lib/sla/calendar";
import { getBusinessHours } from "@/lib/sla/sla";
import { OPEN_STATUSES } from "@/lib/tickets/labels";
import type { Prisma, PurchaseStatus, TicketStatus } from "@/generated/prisma/client";

export type ReportFilters = { from: Date; to: Date; desde: string; hasta: string; companyId?: string; groupId?: string; companyIds?: string[] };

const DAY = 24 * 3600_000;
const bogotaDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" });
const dayKey = (d: Date) => bogotaDay.format(d); // AAAA-MM-DD en hora de Colombia

/** Lunes (AAAA-MM-DD) de la semana de un día AAAA-MM-DD. */
function mondayOf(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}

/** Días o semanas del periodo (por semanas si pasa de 62 días). */
function buckets(desde: string, hasta: string) {
  const weekly = (new Date(hasta).getTime() - new Date(desde).getTime()) / DAY > 62;
  const keys: string[] = [];
  for (let t = new Date(`${desde}T00:00:00Z`).getTime(); t <= new Date(`${hasta}T00:00:00Z`).getTime(); t += DAY) {
    const day = new Date(t).toISOString().slice(0, 10);
    const k = weekly ? mondayOf(day) : day;
    if (keys.at(-1) !== k) keys.push(k);
  }
  return { weekly, keys, keyOf: (d: Date) => (weekly ? mondayOf(dayKey(d)) : dayKey(d)) };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export async function ticketReport(f: ReportFilters) {
  const scope: Prisma.TicketWhereInput = {
    company: { active: true },
    ...(f.companyId ? { companyId: f.companyId } : f.companyIds ? { companyId: { in: f.companyIds } } : {}),
    ...(f.groupId ? { groupId: f.groupId } : {}),
  };
  const select = {
    id: true, createdAt: true, resolvedAt: true, firstResponseAt: true, status: true, slaMet: true,
    slaMinutes: true, slaElapsedMinutes: true, slaDueAt: true,
    company: { select: { name: true } },
    assignee: { select: { id: true, name: true } },
    category: { select: { name: true, parent: { select: { name: true } } } },
  } as const;

  const [created, resolved, open, cfg] = await Promise.all([
    db.ticket.findMany({ where: { ...scope, createdAt: { gte: f.from, lte: f.to } }, select }),
    db.ticket.findMany({ where: { ...scope, resolvedAt: { gte: f.from, lte: f.to } }, select }),
    db.ticket.findMany({ where: { ...scope, status: { in: OPEN_STATUSES } }, select }),
    getBusinessHours(),
  ]);

  // Serie de creados vs resueltos.
  const b = buckets(f.desde, f.hasta);
  const createdBy = new Map(b.keys.map((k) => [k, 0]));
  const resolvedBy = new Map(b.keys.map((k) => [k, 0]));
  for (const t of created) createdBy.set(b.keyOf(t.createdAt), (createdBy.get(b.keyOf(t.createdAt)) ?? 0) + 1);
  for (const t of resolved) resolvedBy.set(b.keyOf(t.resolvedAt!), (resolvedBy.get(b.keyOf(t.resolvedAt!)) ?? 0) + 1);

  const withSla = resolved.filter((t) => t.slaMet !== null);
  const firstResp = created.filter((t) => t.firstResponseAt).map((t) => businessMinutesBetween(t.createdAt, t.firstResponseAt!, cfg));
  const resolution = resolved.filter((t) => t.slaElapsedMinutes !== null).map((t) => t.slaElapsedMinutes!);
  const now = new Date();
  const overdue = open.filter((t) => (t.status === "ABIERTO" || t.status === "EN_PROGRESO") && t.slaDueAt && t.slaDueAt < now).length;

  // Por categoría (categoría principal).
  const byCat = new Map<string, number>();
  for (const t of created) {
    const k = t.category ? (t.category.parent?.name ?? t.category.name) : "Sin categoría";
    byCat.set(k, (byCat.get(k) ?? 0) + 1);
  }
  const byCompany = new Map<string, number>();
  for (const t of created) byCompany.set(t.company.name, (byCompany.get(t.company.name) ?? 0) + 1);

  // Por técnico: resueltos en el periodo, % ANS y abiertos hoy.
  const techs = new Map<string, { name: string; resolved: number; met: number; withSla: number; minutes: number[]; open: number }>();
  const tech = (a: { id: string; name: string } | null) => {
    const k = a?.id ?? "-";
    if (!techs.has(k)) techs.set(k, { name: a?.name ?? "Sin asignar", resolved: 0, met: 0, withSla: 0, minutes: [], open: 0 });
    return techs.get(k)!;
  };
  for (const t of resolved) {
    const r = tech(t.assignee);
    r.resolved++;
    if (t.slaMet !== null) { r.withSla++; if (t.slaMet) r.met++; }
    if (t.slaElapsedMinutes !== null) r.minutes.push(t.slaElapsedMinutes);
  }
  for (const t of open) tech(t.assignee).open++;

  const openByStatus = new Map<TicketStatus, number>();
  for (const t of open) openByStatus.set(t.status, (openByStatus.get(t.status) ?? 0) + 1);

  return {
    weekly: b.weekly,
    series: b.keys.map((k) => ({ key: k, created: createdBy.get(k) ?? 0, resolved: resolvedBy.get(k) ?? 0 })),
    kpi: {
      created: created.length,
      resolved: resolved.length,
      slaPct: withSla.length ? (withSla.filter((t) => t.slaMet).length / withSla.length) * 100 : null,
      slaCount: withSla.length,
      firstResponseMin: avg(firstResp),
      resolutionMin: avg(resolution),
      open: open.length,
      overdue,
    },
    byCategory: [...byCat].sort((a, b) => b[1] - a[1]),
    byCompany: [...byCompany].sort((a, b) => b[1] - a[1]),
    byTech: [...techs.values()]
      .map((r) => ({ name: r.name, resolved: r.resolved, open: r.open, slaPct: r.withSla ? (r.met / r.withSla) * 100 : null, avgMin: avg(r.minutes) }))
      .sort((a, b) => b.resolved - a.resolved || b.open - a.open),
    openByStatus: OPEN_STATUSES.map((s) => [s, openByStatus.get(s) ?? 0] as const),
  };
}

export async function purchaseReport(f: ReportFilters, scope: Prisma.PurchaseRequestWhereInput) {
  const list = await db.purchaseRequest.findMany({
    where: { AND: [scope, { createdAt: { gte: f.from, lte: f.to } }, f.companyId ? { companyId: f.companyId } : {}] },
    select: { status: true, total: true, company: { select: { name: true } } },
  });
  const byStatus = new Map<PurchaseStatus, { n: number; total: number }>();
  const byCompany = new Map<string, number>();
  for (const p of list) {
    const r = byStatus.get(p.status) ?? { n: 0, total: 0 };
    r.n++; r.total += Number(p.total);
    byStatus.set(p.status, r);
    if (["APROBADA", "COMPRADA", "RECIBIDA"].includes(p.status)) byCompany.set(p.company.name, (byCompany.get(p.company.name) ?? 0) + Number(p.total));
  }
  const approvedTotal = [...byCompany.values()].reduce((a, b) => a + b, 0);
  return { count: list.length, byStatus, byCompany: [...byCompany].sort((a, b) => b[1] - a[1]), approvedTotal };
}

/** Lee los filtros de la URL. Por defecto, los últimos 30 días. */
export function parseFilters(sp: Record<string, string | string[] | undefined>): ReportFilters {
  const p = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).slice(0, 40) : "");
  const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s).getTime());
  const today = dayKey(new Date());
  let hasta = valid(p("hasta")) ? p("hasta") : today;
  let desde = valid(p("desde")) ? p("desde") : dayKey(new Date(Date.now() - 29 * DAY));
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  // Máximo dos años por consulta.
  if (new Date(hasta).getTime() - new Date(desde).getTime() > 731 * DAY) desde = dayKey(new Date(new Date(hasta).getTime() - 730 * DAY));
  return {
    desde, hasta,
    from: new Date(`${desde}T00:00:00-05:00`),
    to: new Date(`${hasta}T23:59:59.999-05:00`),
    companyId: /^[a-z0-9]{20,40}$/.test(p("empresa")) ? p("empresa") : undefined,
    groupId: /^[a-z0-9]{20,40}$/.test(p("grupo")) ? p("grupo") : undefined,
  };
}
