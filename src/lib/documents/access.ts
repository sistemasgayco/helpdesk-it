import "server-only";
import { db } from "@/lib/db";
import { isStaff } from "@/lib/auth/dal";
import type { Role } from "@/generated/prisma/client";
import { PREVENTIVE_MONTHS } from "./labels";

/** Documento que la persona puede ver: TI ve todos; cada quien ve los suyos (no los borradores). */
export function findVisibleDoc(user: { id: string; role: Role }, id: string) {
  return db.assetDocument.findFirst({
    where: { id, company: { active: true }, ...(isStaff(user.role) ? {} : { personId: user.id, status: { not: "BORRADOR" } }) },
    include: {
      company: { select: { id: true, name: true, taxId: true, logoPng: true } },
      asset: { select: { id: true, assetTag: true, type: true, hostname: true } },
      person: { select: { id: true, name: true, documentNumber: true } },
      createdBy: { select: { id: true, name: true } },
      tiSigner: { select: { id: true, name: true, jobTitle: true } },
    },
  });
}

export function addMonths(d: Date, months: number) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + months);
  return x;
}

export type PreventiveState = { last: Date | null; next: Date | null; state: "SIN_REGISTRO" | "VENCIDO" | "PRONTO" | "AL_DIA" };

/** Estado del mantenimiento preventivo según la fecha del último. «PRONTO» = vence en 30 días o menos. */
export function preventiveState(last: Date | null, now: Date): PreventiveState {
  if (!last) return { last: null, next: null, state: "SIN_REGISTRO" };
  const next = addMonths(last, PREVENTIVE_MONTHS);
  const days = (next.getTime() - now.getTime()) / 86400000;
  return { last, next, state: days < 0 ? "VENCIDO" : days <= 30 ? "PRONTO" : "AL_DIA" };
}

/** Fecha del último mantenimiento preventivo firmado por TI de cada equipo. */
export async function lastPreventiveByAsset(assetIds?: string[]) {
  const rows = await db.assetDocument.groupBy({
    by: ["assetId"],
    where: { type: "MANTENIMIENTO", maintenanceKind: "PREVENTIVO", status: { in: ["PENDIENTE_FIRMA", "FIRMADO"] }, ...(assetIds ? { assetId: { in: assetIds } } : {}) },
    _max: { performedAt: true },
  });
  return new Map(rows.map((r) => [r.assetId, r._max.performedAt]));
}

/** Ahora (para cálculos en el servidor fuera del render). */
export const nowDate = () => new Date();
