import Link from "next/link";
import { db } from "@/lib/db";
import { isStaff, requireCompany, requireUser, ROLE_LABEL } from "@/lib/auth/dal";
import { visibleTicketsWhere } from "@/lib/tickets/access";
import { toDecideWhere } from "@/lib/purchases/access";
import { OPEN_STATUSES, SLA_PENDING_WHERE } from "@/lib/tickets/labels";
import { Alert, Card } from "@/components/ui";
import { parseFilters, ticketReport } from "@/lib/reports/data";
import { STATUS_LABEL } from "@/lib/tickets/labels";
import { formatMinutes } from "@/lib/sla/calendar";
import { HBars, SegmentedBar, Stat } from "@/components/charts";
import { LineChart } from "@/components/line-chart";

const shortDay = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", timeZone: "UTC" });
import type { Prisma } from "@/generated/prisma/client";

export const metadata = { title: "Panel · Helpdesk IT" };

export default async function PanelPage(props: PageProps<"/panel">) {
  const s = await requireUser();
  const staff = isStaff(s.user.role);
  // El personal de TI no necesita elegir empresa: trabaja con todas a la vez.
  const ctx = staff ? null : await requireCompany();
  const user = s.user;
  const sp = await props.searchParams;
  const base = visibleTicketsWhere(user);
  const open: Prisma.TicketWhereInput = { ...base, status: { in: OPEN_STATUSES } };
  const count = (w: Prisma.TicketWhereInput) => db.ticket.count({ where: { AND: [w] } });

  const stats = staff
    ? [
        { label: "Sin asignar", value: await count({ ...open, assigneeId: null }), href: "/tickets?asignacion=sin" },
        { label: "Asignados a mí", value: await count({ ...open, assigneeId: user.id }), href: "/tickets?asignacion=mios" },
        { label: "ANS vencidos", value: await count({ ...base, status: { in: ["ABIERTO", "EN_PROGRESO"] }, slaDueAt: { lt: new Date() } }), href: "/tickets?ans=vencidos" },
        { label: "Abiertos en total", value: await count(open), href: "/tickets" },
      ]
    : [
        { label: "Mis tickets abiertos", value: await count({ ...open, companyId: ctx!.company.id }), href: "/tickets" },
        { label: "Esperan mi respuesta", value: await count({ ...base, companyId: ctx!.company.id, status: "EN_ESPERA" }), href: "/tickets?estado=EN_ESPERA" },
        { label: "Resueltos por confirmar", value: await count({ ...base, companyId: ctx!.company.id, status: "RESUELTO" }), href: "/tickets?estado=RESUELTO" },
      ];

  // Gerencia: compras que esperan su decisión. TI: compras aprobadas por gestionar.
  const [toApprove, toBuy, myAssets, toEstimate] = await Promise.all([
    db.purchaseRequest.count({ where: toDecideWhere(user) }),
    staff ? db.purchaseRequest.count({ where: { status: { in: ["APROBADA", "COMPRADA"] }, company: { active: true } } }) : 0,
    staff ? 0 : db.asset.count({ where: { assignedToId: user.id, company: { active: true } } }),
    staff ? count({ AND: [base, SLA_PENDING_WHERE] }) : 0,
  ]);

  // TI: indicadores de los últimos 30 días con gráficas.
  const report = staff ? await ticketReport(parseFilters({})) : null;

  return (
    <div className="space-y-6">
      {sp["sin-permiso"] && <Alert>No tiene permiso para ver esa sección con su rol.</Alert>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Hola, {user.name}</h1>
          <p className="mt-1 text-slate-600">
            {staff ? (
              <>Rol <strong>{ROLE_LABEL[user.role]}</strong>: ve los tickets de todas las empresas.</>
            ) : (
              <>Está trabajando en <strong>{ctx!.company.name}</strong> con el rol <strong>{ROLE_LABEL[user.role]}</strong>.</>
            )}
          </p>
        </div>
        <Link href="/tickets/nuevo" className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">Nuevo ticket</Link>
      </div>
      <div className={`grid gap-4 sm:grid-cols-2 ${staff ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        {stats.map((s) => (
          <Link key={s.label} href={s.href}>
            <Card className="h-full transition hover:border-blue-400">
              <p className="text-3xl font-bold text-slate-900">{s.value}</p>
              <p className="mt-1 text-sm text-slate-600">{s.label}</p>
            </Card>
          </Link>
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {toApprove > 0 && (
          <Link href="/compras?estado=por-decidir"><Alert kind="info">Tiene <strong>{toApprove}</strong> solicitud(es) de compra esperando su aprobación.</Alert></Link>
        )}
        {toBuy > 0 && (
          <Link href="/compras"><Alert kind="info"><strong>{toBuy}</strong> compra(s) aprobadas por comprar o recibir.</Alert></Link>
        )}
        {toEstimate > 0 && (
          <Link href="/tickets?ans=por-definir"><Alert kind="info"><strong>{toEstimate}</strong> ticket(s) esperan que TI defina su tiempo estimado (ANS manual).</Alert></Link>
        )}
        {!staff && (
          <Link href="/mis-elementos" className="text-sm text-blue-700 hover:underline">Ver mis elementos tecnológicos ({myAssets})</Link>
        )}
      </div>
      {report && (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2">
            <h2 className="text-lg font-semibold">Últimos 30 días</h2>
            <Link href="/informes" className="text-sm text-blue-700 hover:underline">Ver informes completos →</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Creados" value={report.kpi.created} />
            <Stat label="Resueltos" value={report.kpi.resolved} />
            <Stat label="Cumplimiento de ANS" value={report.kpi.slaPct === null ? "—" : `${Math.round(report.kpi.slaPct)}%`} tone={report.kpi.slaPct === null ? undefined : report.kpi.slaPct >= 90 ? "good" : report.kpi.slaPct < 75 ? "bad" : undefined} />
            <Stat label="Solución promedio" value={report.kpi.resolutionMin === null ? "—" : formatMinutes(report.kpi.resolutionMin)} hint="horas hábiles" />
          </div>
          <div className="grid gap-6 xl:grid-cols-3 [&>*]:min-w-0">
            <Card className="xl:col-span-2">
              <h3 className="mb-3 font-semibold">Tickets creados y resueltos por día</h3>
              <LineChart
                labels={report.series.map((x) => shortDay.format(new Date(x.key)))}
                series={[{ name: "Creados", values: report.series.map((x) => x.created) }, { name: "Resueltos", values: report.series.map((x) => x.resolved) }]}
                caption="Tickets creados y resueltos en los últimos 30 días"
              />
            </Card>
            <div className="space-y-6">
              <Card>
                <h3 className="mb-3 font-semibold">Abiertos por estado</h3>
                <SegmentedBar parts={report.openByStatus.map(([st, n]) => ({ label: STATUS_LABEL[st], value: n }))} />
              </Card>
              <Card>
                <h3 className="mb-3 font-semibold">Por categoría</h3>
                <HBars rows={report.byCategory} max={5} />
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
