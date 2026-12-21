// Formatos del sistema integral HSEQ que se diligencian desde la plataforma.
import type { DocStatus, DocType } from "@/generated/prisma/client";

export const DOC_META: Record<DocType, { code: string; version: string; date: string; title: string; short: string; slug: string }> = {
  ACTA_ENTREGA: { code: "IT-F-05", version: "01", date: "1/02/2025", title: "ACTA ENTREGA DE DISPOSITIVOS ELECTRÓNICOS Y ELEMENTOS VARIOS", short: "Acta de entrega", slug: "acta" },
  MANTENIMIENTO: { code: "IT-F-04", version: "01", date: "1/02/2025", title: "INFORME DE MANTENIMIENTO EQUIPOS DE CÓMPUTO", short: "Informe de mantenimiento", slug: "mantenimiento" },
};

export const DOC_TYPES: DocType[] = ["ACTA_ENTREGA", "MANTENIMIENTO"];
export const parseDocType = (v: string): DocType | null => ((DOC_TYPES as string[]).includes(v) ? (v as DocType) : null);

export const DOC_STATUS_LABEL: Record<DocStatus, string> = {
  BORRADOR: "Borrador",
  PENDIENTE_FIRMA: "Falta la firma de la persona",
  FIRMADO: "Firmado",
  ANULADO: "Anulado",
};
export const DOC_STATUSES: DocStatus[] = ["BORRADOR", "PENDIENTE_FIRMA", "FIRMADO", "ANULADO"];

export const docNumber = (type: DocType, n: number) => `${DOC_META[type].code} N.º ${String(n).padStart(4, "0")}`;

export type ActaItem = { serial: string; descripcion: string; cantidad: number; observacion: string };
export type ActaData = {
  fecha: string; // AAAA-MM-DD
  usuario: string;
  cargo: string;
  area: string;
  hostname: string;
  items: ActaItem[];
  devolucionCortoPlazo: "SI" | "NO" | "";
  observaciones: string;
};
export type MantData = {
  fechaSolicitud: string;
  fechaRealizacion: string;
  solicitante: string;
  area: string;
  cargo: string;
  hostname: string;
  modelo: string;
  serie: string;
  tipo: "PREVENTIVO" | "CORRECTIVO";
  dispositivos: string;
  software: string;
  observaciones: string;
};
export type DocData = ActaData | MantData;

export const MAINT_KIND_LABEL = { PREVENTIVO: "Preventivo", CORRECTIVO: "Correctivo" } as const;

/** Cada cuántos meses toca el mantenimiento preventivo de un equipo. */
export const PREVENTIVE_MONTHS = 6;
export const MAX_ITEMS = 15;
