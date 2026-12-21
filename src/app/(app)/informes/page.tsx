import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { parseFilters, purchaseReport, ticketReport } from "@/lib/reports/data";
import { visiblePurchasesWhere } from "@/lib/purchases/access";
import { PURCHASE_STATUSES, PURCHASE_STATUS_LABEL, money } from "@/lib/purchases/labels";
import { STATUS_LABEL } from "@/lib/tickets/labels";
import { formatMinutes } from "@/lib/sla/calendar";
import { Button, Card, Field, Select } from "@/components/ui";
import { HBars, SegmentedBar, Stat } from "@/components/charts";
import { LineChart } from "@/components/line-chart";

export const metadata = { title: "Informes · Helpdesk IT" };

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n)}%`);
const shortDay = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function ReportsPage(props: PageProps<"/informes">) {
  const s = await requireUser();
  const staff = isStaff(s.user.role);
  // TI ve todo; Gerencia ve los informes de sus empresas.
  if (!staff && !s.user.canApprovePurchases) redirect("/panel?sin-permiso=1");
  const sp = await props.searchParams;
  const f = parseFilters(sp);

  const [companies, groups] = await Promise.all([
    db.company.findMany({ where: { active: true, ...(staff ? {} : { memberships: { some: { userId: s.user.id } } }) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.techGroup.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  if (f.companyId && !companies.some((c) => c.id === f.companyId)) f.companyId = undefined;
  if (!staff) f.companyIds = companies.map((c) => c.id);

  const [t, p] = await Promise.all([ticketReport(f), purchaseReport(f, visiblePurchasesWhere(s.user))]);
  const labels = t.series.map((x) => (t.weekly ? `Sem. ${shortDay.format(new Date(x.key))}` : shortDay.format(new Date(x.key))));
  const qs = new URLSearchParams({ desde: f.desde, hasta: f.hasta, ...(f.companyId ? { empresa: f.companyId } : {}), ...(f.groupId ? { grupo: f.groupId } : {}) });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Informes</h1>
          <p className="text-slate-600">Indicadores de tickets, cumplimiento de ANS y compras. Tiempos en horas hábiles.</p>
        </div>
        <a href={`/api/informes/csv?${qs}`} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">Descargar tickets (Excel/CSV)</a>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-40"><Field label="Desde" name="desde" type="date" defaultValue={f.desde} /></div>
        <div className="w-full sm:w-40"><Field label="Hasta" name="hasta" type="date" defaultValue={f.hasta} /></div>
        <div className="w-full sm:w-52">
          <Select label="Empresa" name="empresa" defaultValue={f.companyId ?? ""}>
            <option value="">Todas</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
        {staff && groups.length > 0 && (
          <div className="w-full sm:w-48">
            <Select label="Grupo" name="grupo" defaultValue={f.groupId ?? ""}>
              <option value="">Todos</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </Select>
          </div>
        )}
        <Button type="submit" variant="secondary">Ver</Button>
      </form>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Tickets creados" value={t.kpi.created} hint={`${t.kpi.resolved} resueltos en el periodo`} />
        <Stat label="Cumplimiento de ANS" value={pct(t.kpi.slaPct)} hint={t.kpi.slaCount ? `de ${t.kpi.slaCount} resueltos con ANS` : "sin tickets resueltos con ANS"} tone={t.kpi.slaPct === null ? undefined : t.kpi.slaPct >= 90 ? "good" : t.kpi.slaPct < 75 ? "bad" : undefined} />
        <Stat label="Primera respuesta (promedio)" value={t.kpi.firstResponseMin === null ? "—" : formatMinutes(t.kpi.firstResponseMin)} />
        <Stat label="Tiempo de solución (promedio)" value={t.kpi.resolutionMin === null ? "—" : formatMinutes(t.kpi.resolutionMin)} hint="sin contar esperas del usuario o de repuesto" />
      </div>

      <div className="grid gap-6 xl:grid-cols-3 [&>*]:min-w-0">
        <Card className="xl:col-span-2">
          <h2 className="mb-3 font-semibold">Tickets creados y resueltos {t.weekly ? "por semana" : "por día"}</h2>
          <LineChart labels={labels} series={[{ name: "Creados", values: t.series.map((x) => x.created) }, { name: "Resueltos", values: t.series.map((x) => x.resolved) }]} caption="Tickets creados y resueltos en el periodo" />
        </Card>
        <Card>
          <h2 className="font-semibold">Abiertos hoy: {t.kpi.open}</h2>
          <p className="mb-3 text-sm text-slate-600">{t.kpi.overdue > 0 ? <Link href="/tickets?ans=vencidos" className="font-medium text-red-700 hover:underline">{t.kpi.overdue} con ANS vencido</Link> : "Ninguno con ANS vencido."}</p>
          <SegmentedBar parts={t.openByStatus.map(([st, n]) => ({ label: STATUS_LABEL[st], value: n }))} />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <h2 className="mb-3 font-semibold">Tickets por categoría</h2>
          <HBars rows={t.byCategory} />
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">Tickets por empresa</h2>
          <HBars rows={t.byCompany} />
        </Card>
      </div>

      {staff && (
        <Card className="overflow-x-auto p-0 sm:p-0">
          <h2 className="px-4 pt-4 font-semibold sm:px-6">Desempeño por técnico</h2>
          <table className="rtable mt-3 w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr><th className="px-4 py-3">Técnico</th><th className="px-4 py-3">Resueltos</th><th className="px-4 py-3">Cumplimiento ANS</th><th className="px-4 py-3">Solución promedio</th><th className="px-4 py-3">Abiertos hoy</th></tr>
            </thead>
            <tbody className="divide-y">
              {t.byTech.length === 0 && <tr><td className="px-4 py-4 text-slate-500" colSpan={5}>Sin datos en el periodo.</td></tr>}
              {t.byTech.map((r) => (
                <tr key={r.name}>
                  <td data-label="Técnico" className="px-4 py-3 font-medium">{r.name}</td>
                  <td data-label="Resueltos" className="px-4 py-3 tabular-nums">{r.resolved}</td>
                  <td data-label="Cumplimiento ANS" className={`px-4 py-3 tabular-nums ${r.slaPct !== null && r.slaPct < 75 ? "text-red-700" : ""}`}>{pct(r.slaPct)}</td>
                  <td data-label="Solución promedio" className="px-4 py-3 tabular-nums">{r.avgMin === null ? "—" : formatMinutes(r.avgMin)}</td>
                  <td data-label="Abiertos hoy" className="px-4 py-3 tabular-nums">{r.open}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <h2 className="font-semibold">Compras del periodo</h2>
          <p className="mb-3 text-sm text-slate-600">{p.count} solicitud(es). Aprobado o comprado: <strong>{money.format(p.approvedTotal)}</strong></p>
          <ul className="divide-y text-sm">
            {PURCHASE_STATUSES.filter((st) => p.byStatus.has(st)).map((st) => (
              <li key={st} className="flex justify-between gap-3 py-2">
                <span>{PURCHASE_STATUS_LABEL[st]}</span>
                <span className="tabular-nums text-slate-700">{p.byStatus.get(st)!.n} · {money.format(p.byStatus.get(st)!.total)}</span>
              </li>
            ))}
            {p.count === 0 && <li className="py-2 text-slate-500">Sin solicitudes en el periodo.</li>}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">Valor aprobado por empresa</h2>
          <HBars rows={p.byCompany} format={(n) => money.format(n)} empty="Sin compras aprobadas en el periodo." />
        </Card>
      </div>
    </div>
  );
}
