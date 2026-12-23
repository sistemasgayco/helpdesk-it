import Link from "next/link";
import { db } from "@/lib/db";
import { requireTicketViewer, visibleTicketsWhere } from "@/lib/tickets/access";
import { OPEN_STATUSES, PRIORITIES, PRIORITY_LABEL, SLA_PENDING_WHERE, STATUSES, STATUS_LABEL, parsePriority, parseStatus } from "@/lib/tickets/labels";
import { Button, Card, Field, Select } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { PriorityBadge, SlaBadge, StatusBadge } from "./badges";
import { getBusinessHours, slaView } from "@/lib/sla/sla";

export const metadata = { title: "Tickets · Helpdesk IT" };

const PAGE_SIZE = 50;
const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota" });

function param(v: string | string[] | undefined, max = 60) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export default async function TicketsPage(props: PageProps<"/tickets">) {
  const v = await requireTicketViewer();
  const sp = await props.searchParams;
  const estado = param(sp.estado) || "abiertos";
  const prioridad = parsePriority(param(sp.prioridad));
  const asignacion = v.staff ? param(sp.asignacion) : "";
  // TI ve todas las empresas juntas; puede filtrar por una.
  const companies = v.staff ? await db.company.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const empresa = v.staff && companies.some((c) => c.id === param(sp.empresa)) ? param(sp.empresa) : "";
  const q = param(sp.q, 100);
  const page = Math.max(1, Math.min(1000, Number(param(sp.pagina)) || 1));

  const and: Prisma.TicketWhereInput[] = [visibleTicketsWhere(v.user)];
  if (v.staff) {
    if (empresa) and.push({ companyId: empresa });
  } else if (v.company) {
    and.push({ companyId: v.company.id });
  }
  if (estado === "abiertos") and.push({ status: { in: OPEN_STATUSES } });
  else if (parseStatus(estado)) and.push({ status: parseStatus(estado)! });
  if (prioridad) and.push({ priority: prioridad });
  if (asignacion === "mios") and.push({ assigneeId: v.user.id });
  if (asignacion === "sin") and.push({ assigneeId: null });
  if (asignacion === "grupo") and.push({ group: { members: { some: { userId: v.user.id } } } });
  if (asignacion === "observo") and.push({ watchers: { some: { userId: v.user.id } } });
  const ans = param(sp.ans);
  if (ans === "vencidos") and.push({ status: { in: ["ABIERTO", "EN_PROGRESO"] }, slaDueAt: { lt: new Date() } });
  if (ans === "por-definir") and.push(SLA_PENDING_WHERE);
  if (ans === "incumplidos") and.push({ slaMet: false });
  if (q) {
    const n = Number(q.replace(/^#/, ""));
    and.push({ OR: [{ title: { contains: q, mode: "insensitive" } }, ...(Number.isInteger(n) && n > 0 ? [{ number: n }] : [])] });
  }
  const where: Prisma.TicketWhereInput = { AND: and };

  const [total, tickets, hours] = await Promise.all([
    db.ticket.count({ where }),
    db.ticket.findMany({
      where,
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, number: true, title: true, status: true, priority: true, updatedAt: true, requesterId: true,
        slaManual: true, slaMinutes: true, slaDueAt: true, slaElapsedMinutes: true, slaMet: true,
        company: { select: { name: true } },
        requester: { select: { name: true } },
        assignee: { select: { name: true } },
      },
    }),
    getBusinessHours(),
  ]);
  const showCompany = v.staff && !empresa;
  const qs = (p: number) => {
    const u = new URLSearchParams();
    for (const [k, val] of Object.entries({ estado, prioridad: prioridad ?? "", asignacion, empresa, ans, q })) if (val) u.set(k, val);
    u.set("pagina", String(p));
    return `/tickets?${u}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{v.staff ? "Tickets" : "Mis tickets"}</h1>
          <p className="text-slate-600">
            {v.staff ? (showCompany ? "Todas las empresas." : `Empresa: ${companies.find((c) => c.id === empresa)?.name}.`) : `Sus solicitudes en ${v.company?.name}.`}
          </p>
        </div>
        <Link href="/tickets/nuevo" className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">Nuevo ticket</Link>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3">
        {v.staff && (
          <div className="w-full sm:w-48">
            <Select label="Empresa" name="empresa" defaultValue={empresa}>
              <option value="">Todas</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
        )}
        <div className="w-full sm:w-48">
          <Select label="Estado" name="estado" defaultValue={estado}>
            <option value="abiertos">Abiertos (sin resolver)</option>
            <option value="todos">Todos</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </Select>
        </div>
        <div className="w-full sm:w-36">
          <Select label="Prioridad" name="prioridad" defaultValue={prioridad ?? ""}>
            <option value="">Todas</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </Select>
        </div>
        {v.staff && (
          <div className="w-full sm:w-44">
            <Select label="Asignación" name="asignacion" defaultValue={asignacion}>
              <option value="">Todos</option>
              <option value="mios">Asignados a mí</option>
              <option value="sin">Sin asignar</option>
              <option value="grupo">De mis grupos</option>
              <option value="observo">Que observo</option>
            </Select>
          </div>
        )}
        <div className="w-full sm:w-40">
          <Select label="ANS" name="ans" defaultValue={ans}>
            <option value="">Todos</option>
            <option value="vencidos">Vencidos</option>
            <option value="por-definir">Por definir</option>
            <option value="incumplidos">Incumplidos</option>
          </Select>
        </div>
        <div className="w-full sm:w-56"><Field label="Buscar" name="q" defaultValue={q} placeholder="Número o título" /></div>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </form>

      <Card className="overflow-x-auto p-0 sm:p-0">
        {tickets.length === 0 ? (
          <p className="p-6 text-sm text-slate-600">No hay tickets con estos filtros.</p>
        ) : (
          <table className="rtable w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Título</th>
                {showCompany && <th className="px-4 py-3">Empresa</th>}
                {v.staff && <th className="px-4 py-3">Solicitante</th>}
                <th className="px-4 py-3">Prioridad</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">ANS</th>
                <th className="px-4 py-3">Asignado</th>
                <th className="px-4 py-3">Actualizado</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {tickets.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 text-slate-500 max-md:hidden">{t.number}</td>
                  <td data-label="Título" className="px-4 py-3"><Link href={`/tickets/${t.id}`} className="font-medium text-blue-700 hover:underline"><span className="text-slate-400 md:hidden">#{t.number} </span>{t.title}</Link>
                    {!v.staff && t.requesterId !== v.user.id && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">Observador</span>}</td>
                  {showCompany && <td data-label="Empresa" className="px-4 py-3">{t.company.name}</td>}
                  {v.staff && <td data-label="Solicitante" className="px-4 py-3">{t.requester.name}</td>}
                  <td data-label="Prioridad" className="px-4 py-3"><PriorityBadge priority={t.priority} /></td>
                  <td data-label="Estado" className="px-4 py-3"><StatusBadge status={t.status} /></td>
                  <td data-label="ANS" className="px-4 py-3"><SlaBadge sla={slaView(t, hours)} /></td>
                  <td data-label="Asignado" className="px-4 py-3 text-slate-600">{t.assignee?.name ?? "—"}</td>
                  <td data-label="Actualizado" className="whitespace-nowrap px-4 py-3 text-slate-500">{fmt.format(t.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {total > PAGE_SIZE && (
        <div className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={qs(page - 1)} className="text-blue-700 hover:underline">← Anterior</Link>}
          <span className="text-slate-600">Página {page} de {Math.ceil(total / PAGE_SIZE)} · {total} tickets</span>
          {page * PAGE_SIZE < total && <Link href={qs(page + 1)} className="text-blue-700 hover:underline">Siguiente →</Link>}
        </div>
      )}
    </div>
  );
}
