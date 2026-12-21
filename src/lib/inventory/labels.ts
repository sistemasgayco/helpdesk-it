import type { AssetStatus } from "@/generated/prisma/enums";

export const ASSET_STATUSES: AssetStatus[] = ["EN_USO", "EN_BODEGA", "EN_REPARACION", "DADO_DE_BAJA"];

export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = {
  EN_USO: "En uso",
  EN_BODEGA: "En bodega",
  EN_REPARACION: "En reparación",
  DADO_DE_BAJA: "Dado de baja (inactivo)",
};

export const ASSET_STATUS_STYLE: Record<AssetStatus, string> = {
  EN_USO: "bg-green-100 text-green-800",
  EN_BODEGA: "bg-slate-100 text-slate-700",
  EN_REPARACION: "bg-amber-100 text-amber-800",
  DADO_DE_BAJA: "bg-red-100 text-red-800",
};

/** Sugerencias para el campo "tipo" (se puede escribir otro). */
export const ASSET_TYPES = [
  "Computador portátil",
  "Computador de escritorio",
  "Monitor",
  "Impresora",
  "Escáner",
  "Teléfono IP",
  "Celular",
  "Tablet",
  "Diadema",
  "Teclado",
  "Mouse",
  "UPS",
  "Router / Switch",
  "Licencia de software",
  "Otro",
];

export function parseAssetStatus(v: string): AssetStatus | null {
  return (ASSET_STATUSES as string[]).includes(v) ? (v as AssetStatus) : null;
}

export function assetLabel(a: { assetTag: string; type: string; brand?: string | null; model?: string | null }) {
  return [a.assetTag, a.type, [a.brand, a.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
}

/** Tipos habituales de elementos que acompañan a un equipo. */
export const COMPONENT_TYPES = ["Monitor", "Teclado", "Mouse", "Diadema", "Cámara web", "Parlantes", "Base para portátil", "Cargador", "Docking station", "UPS", "Lector de código de barras", "Impresora"];
