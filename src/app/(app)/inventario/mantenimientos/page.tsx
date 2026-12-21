import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { lastPreventiveByAsset, nowDate, preventiveState, type PreventiveState } from "@/lib/documents/access";
import { PREVENTIVE_MONTHS } from "@/lib/documents/labels";
import { Button, Card, Select } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";

export const metadata = { title: "Mantenimiento preventivo · Helpdesk IT" };

const fday = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" });
const param = (v: string | string[] | undefined, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const STATE_LABEL: Record<PreventiveState["state"], string> = {
  SIN_REGISTRO: "Sin registro",
  VENCIDO: "Vencido",
  PRONTO: "Vence en 30 días o menos",
  AL_DIA: "Al día",
};
const STATE_CLASS: Record<PreventiveState["state"], string> = {
  SIN_REGISTRO: "text-red-700",
  VENCIDO: "text-red-700",
  PRONTO: "text-amber-700",
  AL_DIA: "text-emerald-700",
};
const ORDER = { SIN_REGISTRO: 0, VENCIDO: 1, PRONTO: 2, AL_DIA: 3 } as const;

/** Equipos de cómputo: los que vienen de OCS o cuyo tipo es computador/portátil. */
const computerWhere: Prisma.AssetWhereInput = {
  status: { not: "DADO_DE_BAJA" },
  parentId: null,
  company: { active: true },
  OR: [{ ocs: { isNot: null } }, { type: { contains: "computador", mode: "insensitive" } }, { type: { contains: "portátil", mode: "insensitive" } }],
};

export default async function MaintenancePage(props: PageProps<"/inventario/mantenimientos">) {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/mis-elementos");
  const sp = await props.searchParams;
  const companies = await db.company.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const empresa = companies.some((c) => c.id === param(sp.empresa)) ? param(sp.empresa) : "";
  const estado = param(sp.estado) as PreventiveState["state"] | "";
  const assets = await db.asset.findMany({
    where: { ...computerWhere, ...(empresa ? { companyId: empresa } : {}) },
    select: { id: true, assetTag: true, hostname: true, type: true, company: { select: { name: true } }, area: { select: { name: true } }, assignedTo: { select: { name: true } } },
  });
  const last = await lastPreventiveByAsset();
  const now = nowDate();
  const all = assets.map((a) => ({ ...a, p: preventiveState(last.get(a.id) ?? null, now) }));
  const counts = all.reduce((m, a) => ({ ...m, [a.p.state]: (m[a.p.state] ?? 0) + 1 }), {} as Record<string, number>);
  const rows = all
    .filter((a) => !estado || a.p.state === estado)
    .sort((a, b) => ORDER[a.p.state] - ORDER[b.p.state] || (a.p.next?.getTime() ?? 0) - (b.p.next?.getTime() ?? 0) || a.assetTag.localeCompare(b.assetTag))
    .slice(0, 500);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/inventario" className="text-sm text-blue-700 hover:underline">← Inventario</Link>
        <h1 className="mt-2 text-2xl font-bold">Mantenimiento preventivo</h1>
        <p className="text-slate-600">Cada equipo de cómputo debe tener un mantenimiento preventivo cada {PREVENTIVE_MONTHS} meses. Cuenta el informe IT-F-04 preventivo firmado por TI.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {(Object.keys(STATE_LABEL) as PreventiveState["state"][]).map((k) => (
          <Link key={k} href={`/inventario/mantenimientos?estado=${k}${empresa ? `&empresa=${empresa}` : ""}`}>
            <Card className={estado === k ? "ring-2 ring-blue-600" : ""}>
              <p className="text-sm text-slate-600">{STATE_LABEL[k]}</p>
              <p className={`text-2xl font-bold ${STATE_CLASS[k]}`}>{counts[k] ?? 0}</p>
            </Card>
          </Link>
        ))}
      </div>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <div className="w-full sm:w-64">
          <Select label="Empresa" name="empresa" defaultValue={empresa}>
            <option value="">Todas</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
        <div className="w-full sm:w-64">
          <Select label="Estado" name="estado" defaultValue={estado}>
            <option value="">Todos</option>
            {(Object.keys(STATE_LABEL) as PreventiveState["state"][]).map((k) => <option key={k} value={k}>{STATE_LABEL[k]}</option>)}
          </Select>
        </div>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </form>
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr><th className="px-4 py-3">Equipo</th><th className="px-4 py-3">Lo tiene</th><th className="px-4 py-3">Último preventivo</th><th className="px-4 py-3">Próximo</th><th className="px-4 py-3">Estado</th></tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className="px-4 py-2">
                  <Link href={`/inventario/${a.id}`} className="font-medium text-blue-700 hover:underline">{a.hostname ?? a.assetTag}</Link>
                  <span className="block text-xs text-slate-500">{a.company.name}{a.area ? ` · ${a.area.name}` : ""}</span>
                </td>
                <td className="px-4 py-2">{a.assignedTo?.name ?? <span className="text-slate-400">—</span>}</td>
                <td className="px-4 py-2">{a.p.last ? fday.format(a.p.last) : "—"}</td>
                <td className="px-4 py-2">{a.p.next ? fday.format(a.p.next) : "Ya"}</td>
                <td className={`px-4 py-2 font-medium ${STATE_CLASS[a.p.state]}`}>{STATE_LABEL[a.p.state]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-4 text-sm text-slate-500">No hay equipos con ese filtro.</p>}
      </div>
    </div>
  );
}
