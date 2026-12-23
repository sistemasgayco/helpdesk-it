import type { TicketPriority, TicketStatus } from "@/generated/prisma/enums";

export const STATUSES: TicketStatus[] = ["ABIERTO", "EN_PROGRESO", "EN_ESPERA", "EN_ESPERA_REPUESTO", "RESUELTO", "CERRADO"];
export const PRIORITIES: TicketPriority[] = ["BAJA", "MEDIA", "ALTA", "CRITICA"];
export const OPEN_STATUSES: TicketStatus[] = ["ABIERTO", "EN_PROGRESO", "EN_ESPERA", "EN_ESPERA_REPUESTO"];

export const STATUS_LABEL: Record<TicketStatus, string> = {
  ABIERTO: "Abierto",
  EN_PROGRESO: "En progreso",
  EN_ESPERA: "En espera del usuario",
  EN_ESPERA_REPUESTO: "En espera de repuesto",
  RESUELTO: "Resuelto",
  CERRADO: "Cerrado",
};

export const STATUS_STYLE: Record<TicketStatus, string> = {
  ABIERTO: "bg-blue-100 text-blue-800",
  EN_PROGRESO: "bg-amber-100 text-amber-800",
  EN_ESPERA: "bg-purple-100 text-purple-800",
  EN_ESPERA_REPUESTO: "bg-fuchsia-100 text-fuchsia-800",
  RESUELTO: "bg-green-100 text-green-800",
  CERRADO: "bg-slate-200 text-slate-700",
};

export const PRIORITY_LABEL: Record<TicketPriority, string> = {
  BAJA: "Baja",
  MEDIA: "Media",
  ALTA: "Alta",
  CRITICA: "Crítica",
};

export const PRIORITY_STYLE: Record<TicketPriority, string> = {
  BAJA: "bg-slate-100 text-slate-700",
  MEDIA: "bg-sky-100 text-sky-800",
  ALTA: "bg-orange-100 text-orange-800",
  CRITICA: "bg-red-600 text-white",
};

/** Tickets de ANS manual a los que TI todavía no les define el tiempo estimado. */
export const SLA_PENDING_WHERE = { slaManual: true, slaMinutes: null, status: { in: OPEN_STATUSES } };

export function parseStatus(v: string): TicketStatus | null {
  return (STATUSES as string[]).includes(v) ? (v as TicketStatus) : null;
}

export function parsePriority(v: string): TicketPriority | null {
  return (PRIORITIES as string[]).includes(v) ? (v as TicketPriority) : null;
}
