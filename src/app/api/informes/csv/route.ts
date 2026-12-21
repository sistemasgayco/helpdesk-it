import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getActiveSession, isStaff } from "@/lib/auth/dal";
import { parseFilters } from "@/lib/reports/data";
import { STATUS_LABEL, PRIORITY_LABEL } from "@/lib/tickets/labels";

// Tickets creados en el periodo, en CSV (se abre en Excel). Solo TI.
const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota" });
// Evita que Excel ejecute fórmulas escritas en un campo (inyección CSV).
const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET(req: NextRequest) {
  const s = await getActiveSession();
  if (!s || s.user.mustChangePassword || !isStaff(s.user.role)) return new Response("No autorizado", { status: 401 });
  const f = parseFilters(Object.fromEntries(req.nextUrl.searchParams));
  const rows = await db.ticket.findMany({
    where: { company: { active: true }, createdAt: { gte: f.from, lte: f.to }, ...(f.companyId ? { companyId: f.companyId } : {}), ...(f.groupId ? { groupId: f.groupId } : {}) },
    orderBy: { createdAt: "asc" },
    take: 20000,
    select: {
      number: true, title: true, status: true, priority: true, createdAt: true, firstResponseAt: true, resolvedAt: true,
      slaMinutes: true, slaElapsedMinutes: true, slaMet: true,
      company: { select: { name: true } }, requester: { select: { name: true } }, assignee: { select: { name: true } },
      group: { select: { name: true } }, category: { select: { name: true, parent: { select: { name: true } } } },
    },
  });
  const head = ["Empresa", "Número", "Título", "Categoría", "Subcategoría", "Prioridad", "Estado", "Solicitante", "Grupo", "Técnico", "Creado", "Primera respuesta", "Resuelto", "ANS (horas)", "Horas hábiles usadas", "Cumplió ANS"];
  const lines = rows.map((t) => [
    t.company.name, t.number, t.title,
    t.category?.parent?.name ?? t.category?.name ?? "", t.category?.parent ? t.category.name : "",
    PRIORITY_LABEL[t.priority], STATUS_LABEL[t.status], t.requester.name, t.group?.name ?? "", t.assignee?.name ?? "",
    fmt.format(t.createdAt), t.firstResponseAt ? fmt.format(t.firstResponseAt) : "", t.resolvedAt ? fmt.format(t.resolvedAt) : "",
    t.slaMinutes !== null ? (t.slaMinutes / 60).toFixed(1).replace(".", ",") : "",
    t.slaElapsedMinutes !== null ? (t.slaElapsedMinutes / 60).toFixed(1).replace(".", ",") : "",
    t.slaMet === null ? "" : t.slaMet ? "Sí" : "No",
  ].map(cell).join(";"));
  // BOM + punto y coma: Excel en español lo abre con columnas y tildes correctas.
  const body = "\uFEFF" + [head.map(cell).join(";"), ...lines].join("\r\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tickets_${f.desde}_${f.hasta}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
