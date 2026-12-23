import "server-only";
import { db } from "@/lib/db";
import type { TicketStatus } from "@/generated/prisma/client";
import {
  addBusinessMinutes,
  businessMinutesBetween,
  DEFAULT_BUSINESS_HOURS,
  type BusinessHours,
} from "./calendar";

const SETTING_KEY = "businessHours";
const RUNNING: TicketStatus[] = ["ABIERTO", "EN_PROGRESO"];

export async function getBusinessHours(): Promise<BusinessHours> {
  const row = await db.setting.findUnique({ where: { key: SETTING_KEY } });
  if (!row) return DEFAULT_BUSINESS_HOURS;
  const v = row.value as Partial<BusinessHours>;
  return {
    days: Array.isArray(v.days) && v.days.length === 7 ? v.days : DEFAULT_BUSINESS_HOURS.days,
    colombiaHolidays: v.colombiaHolidays ?? true,
    extraHolidays: Array.isArray(v.extraHolidays) ? v.extraHolidays : [],
  };
}

export async function saveBusinessHours(cfg: BusinessHours) {
  await db.setting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value: cfg },
    update: { value: cfg },
  });
}

/**
 * ANS de una categoría o subcategoría; la subcategoría hereda el modo y las horas de su categoría.
 * Si es manual no hay minutos: los define TI en cada ticket.
 */
export async function slaForCategory(categoryId: string | null): Promise<{ manual: boolean; minutes: number | null }> {
  if (!categoryId) return { manual: false, minutes: null };
  const c = await db.ticketCategory.findUnique({
    where: { id: categoryId },
    select: { slaHours: true, slaMode: true, parent: { select: { slaHours: true, slaMode: true } } },
  });
  const hours = c?.slaHours ?? c?.parent?.slaHours ?? null;
  if ((c?.slaMode ?? c?.parent?.slaMode) === "MANUAL") return { manual: true, minutes: null };
  return { manual: false, minutes: hours ? hours * 60 : null };
}

/**
 * Recalcula el ANS del ticket a partir de su historial de estados.
 * El reloj corre en "Abierto" y "En progreso", se pausa en "En espera del
 * usuario" o "En espera de repuesto" y se detiene al resolver o cerrar (y vuelve a correr si se reabre).
 * En el ANS manual solo cuenta desde que TI definió el tiempo estimado (slaStartAt).
 */
export async function recomputeTicketSla(ticketId: string, cfg?: BusinessHours) {
  const t = await db.ticket.findUnique({
    where: { id: ticketId },
    select: {
      createdAt: true,
      status: true,
      slaMinutes: true,
      slaStartAt: true,
      events: { where: { type: "ESTADO" }, orderBy: { createdAt: "asc" }, select: { toValue: true, createdAt: true } },
    },
  });
  if (!t) return;
  const hours = cfg ?? (await getBusinessHours());

  const start = t.slaStartAt ?? t.createdAt;
  const fromStart = (d: Date) => (d < start ? start : d);
  let elapsed = 0;
  let runStart: Date | null = start;
  for (const e of t.events) {
    const running = RUNNING.includes(e.toValue as TicketStatus);
    if (runStart && !running) {
      elapsed += businessMinutesBetween(runStart, e.createdAt, hours);
      runStart = null;
    } else if (!runStart && running) {
      runStart = fromStart(e.createdAt);
    }
  }

  const now = new Date();
  const live = runStart ? elapsed + businessMinutesBetween(runStart, now, hours) : elapsed;
  const done = t.status === "RESUELTO" || t.status === "CERRADO";
  const target = t.slaMinutes;

  await db.ticket.update({
    where: { id: ticketId },
    data: {
      slaElapsedMinutes: live,
      // Vencimiento estable mientras el reloj corre: inicio del tramo + lo que faltaba.
      slaDueAt: target && runStart ? addBusinessMinutes(runStart, Math.max(0, target - elapsed), hours) : null,
      slaMet: target && done ? live <= target : null,
    },
  });
}

export type SlaView =
  | { kind: "none" }
  | { kind: "pending" } // ANS manual sin tiempo estimado todavía
  | { kind: "running"; remaining: number; overdue: boolean; dueAt: Date }
  | { kind: "paused"; elapsed: number; target: number }
  | { kind: "done"; met: boolean; elapsed: number; target: number };

/** Estado del ANS para mostrar en pantalla, calculado al momento. */
export function slaView(
  t: { status: TicketStatus; slaManual: boolean; slaMinutes: number | null; slaDueAt: Date | null; slaElapsedMinutes: number | null; slaMet: boolean | null },
  cfg: BusinessHours,
  now = new Date(),
): SlaView {
  const finished = t.status === "RESUELTO" || t.status === "CERRADO";
  if (!t.slaMinutes) return { kind: t.slaManual && !finished ? "pending" : "none" };
  if (finished) {
    return { kind: "done", met: t.slaMet ?? (t.slaElapsedMinutes ?? 0) <= t.slaMinutes, elapsed: t.slaElapsedMinutes ?? 0, target: t.slaMinutes };
  }
  if (t.status === "EN_ESPERA" || t.status === "EN_ESPERA_REPUESTO" || !t.slaDueAt) return { kind: "paused", elapsed: t.slaElapsedMinutes ?? 0, target: t.slaMinutes };
  const overdue = now > t.slaDueAt;
  const remaining = overdue ? businessMinutesBetween(t.slaDueAt, now, cfg) : businessMinutesBetween(now, t.slaDueAt, cfg);
  return { kind: "running", remaining, overdue, dueAt: t.slaDueAt };
}
