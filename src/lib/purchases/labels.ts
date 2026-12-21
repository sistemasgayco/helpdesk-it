import type { PurchaseKind, PurchaseStatus } from "@/generated/prisma/enums";

export const PURCHASE_STATUSES: PurchaseStatus[] = ["PENDIENTE_DIRECTOR", "PENDIENTE", "APROBADA", "RECHAZADA", "COMPRADA", "RECIBIDA", "CANCELADA"];

export const PURCHASE_STATUS_LABEL: Record<PurchaseStatus, string> = {
  BORRADOR: "Borrador",
  PENDIENTE_DIRECTOR: "Pendiente del director",
  PENDIENTE: "Pendiente de Gerencia",
  APROBADA: "Aprobada",
  RECHAZADA: "Rechazada",
  COMPRADA: "Comprada",
  RECIBIDA: "Recibida",
  CANCELADA: "Cancelada",
};

export const PURCHASE_STATUS_STYLE: Record<PurchaseStatus, string> = {
  BORRADOR: "bg-slate-100 text-slate-700",
  PENDIENTE_DIRECTOR: "bg-orange-100 text-orange-800",
  PENDIENTE: "bg-amber-100 text-amber-800",
  APROBADA: "bg-blue-100 text-blue-800",
  RECHAZADA: "bg-red-100 text-red-800",
  COMPRADA: "bg-indigo-100 text-indigo-800",
  RECIBIDA: "bg-green-100 text-green-800",
  CANCELADA: "bg-slate-200 text-slate-600",
};

export const PURCHASE_KIND_LABEL: Record<PurchaseKind, string> = {
  REPUESTO: "Repuesto",
  COMPRA: "Compra",
};

export function parsePurchaseStatus(v: string): PurchaseStatus | null {
  return (PURCHASE_STATUSES as string[]).includes(v) ? (v as PurchaseStatus) : null;
}

export const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 2 });

/** Solicitudes que siguen abiertas (aún pueden cambiar de estado). */
export const OPEN_PURCHASE_STATUSES: PurchaseStatus[] = ["PENDIENTE_DIRECTOR", "PENDIENTE", "APROBADA", "COMPRADA"];
