import "server-only";
// Garantías: estado de cada elemento y aviso a TI cuando una está por vencer.
import { db } from "@/lib/db";
import { notify, staffIds } from "@/lib/notify/notify";

/** Días de anticipación con que se avisa que una garantía va a vencer. */
export const WARRANTY_ALERT_DAYS = 30;

export type WarrantyInfo = { state: "VIGENTE" | "POR_VENCER" | "VENCIDA"; days: number };

/** Estado de la garantía según su fecha de fin (null si no tiene). */
export function warrantyInfo(until: Date | null | undefined): WarrantyInfo | null {
  if (!until) return null;
  const days = Math.ceil((until.getTime() - Date.now()) / 86400000);
  return { days, state: days < 0 ? "VENCIDA" : days <= WARRANTY_ALERT_DAYS ? "POR_VENCER" : "VIGENTE" };
}

export function warrantyText(w: WarrantyInfo) {
  if (w.state === "VENCIDA") return `Garantía vencida hace ${-w.days} día(s)`;
  if (w.state === "POR_VENCER") return w.days === 0 ? "La garantía vence hoy" : `La garantía vence en ${w.days} día(s)`;
  return `Garantía vigente (${w.days} días)`;
}

/** Rango de fechas de fin para el filtro del inventario. */
export function warrantyRange(kind: "por-vencer" | "vencida") {
  const now = new Date();
  return kind === "vencida" ? { lt: now } : { gte: now, lte: new Date(now.getTime() + WARRANTY_ALERT_DAYS * 86400000) };
}

let running = false;

/**
 * Avisa al personal de TI (campana y correo) de las garantías que vencen en los
 * próximos 30 días. Cada fecha de fin se avisa una sola vez; si se cambia la
 * fecha, se vuelve a avisar.
 */
export async function checkWarranties() {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const limit = new Date(now.getTime() + WARRANTY_ALERT_DAYS * 86400000);
    const due = await db.asset.findMany({
      where: { status: { not: "DADO_DE_BAJA" }, company: { active: true }, warrantyUntil: { gte: now, lte: limit } },
      select: { id: true, assetTag: true, type: true, hostname: true, warrantyUntil: true, warrantyAlertFor: true, company: { select: { name: true } } },
      orderBy: { warrantyUntil: "asc" },
    });
    const fresh = due.filter((a) => a.warrantyAlertFor?.getTime() !== a.warrantyUntil!.getTime());
    if (fresh.length === 0) return;
    const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" });
    await notify(await staffIds(), {
      title: fresh.length === 1 ? `Garantía por vencer: ${fresh[0].hostname ?? fresh[0].assetTag}` : `${fresh.length} garantías vencen en los próximos ${WARRANTY_ALERT_DAYS} días`,
      body: fresh.slice(0, 10).map((a) => `${a.hostname ?? a.assetTag} (${a.type}, ${a.company.name}): vence el ${fmt.format(a.warrantyUntil!)}`).join("\n") + (fresh.length > 10 ? "\n…" : ""),
      link: fresh.length === 1 ? `/inventario/${fresh[0].id}` : "/inventario?garantia=por-vencer",
    });
    for (const a of fresh) await db.asset.update({ where: { id: a.id }, data: { warrantyAlertFor: a.warrantyUntil } });
  } finally {
    running = false;
  }
}
