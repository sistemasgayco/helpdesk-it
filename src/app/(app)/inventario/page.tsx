import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { createAssetAction } from "@/lib/inventory/actions";
import { ASSET_STATUSES, ASSET_STATUS_LABEL, parseAssetStatus } from "@/lib/inventory/labels";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Card, Field, Select } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { AssetFields, AssetStatusBadge } from "./asset-ui";
import { STALE_DAYS, daysSince, staleCutoff } from "@/lib/ocs/sync";
import { WARRANTY_ALERT_DAYS, warrantyInfo, warrantyRange, warrantyText } from "@/lib/inventory/warranty";

export const metadata = { title: "Inventario · Helpdesk IT" };

const PAGE_SIZE = 50;
const param = (v: string | string[] | undefined, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export default async function InventoryPage(props: PageProps<"/inventario">) {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/mis-elementos");
  const sp = await props.searchParams;

  const companies = await db.company.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const empresa = companies.some((c) => c.id === param(sp.empresa)) ? param(sp.empresa) : "";
  const estado = parseAssetStatus(param(sp.estado));
  const persona = param(sp.persona, 40);
  const tipo = param(sp.tipo, 60);
  const q = param(sp.q, 100);
  const sinReporte = param(sp.ocs) === "sin-reporte";
  const garantia = param(sp.garantia) === "por-vencer" ? "por-vencer" : param(sp.garantia) === "vencida" ? "vencida" : null;
  const page = Math.max(1, Math.min(1000, Number(param(sp.pagina)) || 1));

  const where: Prisma.AssetWhereInput = {
    company: { active: true },
    ...(empresa ? { companyId: empresa } : {}),
    ...(estado ? { status: estado } : param(sp.estado) === "todos" ? {} : { status: { not: "DADO_DE_BAJA" } }),
    ...(persona === "sin" ? { assignedToId: null } : persona ? { assignedToId: persona } : {}),
    ...(tipo ? { type: { equals: tipo, mode: "insensitive" } } : {}),
    ...(sinReporte ? { ocs: { lastSeenAt: { lt: staleCutoff() } } } : {}),
    ...(garantia ? { warrantyUntil: warrantyRange(garantia) } : {}),
    ...(q
      ? {
          OR: [
            { assetTag: { contains: q, mode: "insensitive" } },
            { hostname: { contains: q, mode: "insensitive" } },
            { area: { name: { contains: q, mode: "insensitive" } } },
            { serialNumber: { contains: q, mode: "insensitive" } },
            { brand: { contains: q, mode: "insensitive" } },
            { model: { contains: q, mode: "insensitive" } },
            { assignedTo: { name: { contains: q, mode: "insensitive" } } },
            { assignedTo: { documentNumber: { contains: q.toUpperCase() } } },
          ],
        }
      : {}),
  };

  const ocsPending = await db.ocsComputer.count({ where: { assetId: null, ignored: false } });
  const warrantySoon = await db.asset.count({ where: { status: { not: "DADO_DE_BAJA" }, company: { active: true }, warrantyUntil: warrantyRange("por-vencer") } });
  const staleBefore = staleCutoff().getTime();
  const [total, assets, types, personName, formCompany] = await Promise.all([
    db.asset.count({ where }),
    db.asset.findMany({
      where,
      orderBy: [{ company: { name: "asc" } }, { assetTag: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, assetTag: true, type: true, brand: true, model: true, serialNumber: true, status: true, location: true, hostname: true, warrantyUntil: true,
        area: { select: { name: true } },
        parent: { select: { id: true, assetTag: true } },
        ocs: { select: { lastSeenAt: true } },
        company: { select: { name: true } },
        assignedTo: { select: { id: true, name: true, jobTitle: true } },
        _count: { select: { tickets: true, components: true } },
      },
    }),
    db.asset.findMany({ distinct: ["type"], select: { type: true }, orderBy: { type: "asc" } }),
    persona && persona !== "sin" ? db.user.findUnique({ where: { id: persona }, select: { name: true } }) : null,
    empresa ? db.company.findUnique({ where: { id: empresa }, select: { id: true, name: true } }) : null,
  ]);

  // Personas a las que se puede asignar al registrar (si hay empresa elegida en el filtro).
  const holders = formCompany
    ? await db.user.findMany({
        where: { active: true, OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId: formCompany.id } } }] },
        select: { id: true, name: true, documentNumber: true },
        orderBy: { name: "asc" },
      })
    : [];

  const qs = (p: number) => {
    const u = new URLSearchParams();
    for (const [k, val] of Object.entries({ empresa, estado: param(sp.estado), persona, tipo, q, ocs: sinReporte ? "sin-reporte" : "", garantia: garantia ?? "" })) if (val) u.set(k, val);
    u.set("pagina", String(p));
    return `/inventario?${u}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Inventario tecnológico</h1>
          <p className="text-slate-600">
            {garantia === "por-vencer" ? `Garantías que vencen en los próximos ${WARRANTY_ALERT_DAYS} días.` : garantia === "vencida" ? "Elementos con la garantía vencida." : sinReporte ? `Equipos que no reportan a OCS hace más de ${STALE_DAYS} días.` : personName ? `Elementos de ${personName.name}.` : "Quién tiene cada elemento, en todas las empresas."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href="/inventario/ocs" className="rounded-lg border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50">
            OCS Inventory{ocsPending > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-xs text-white">{ocsPending}</span>}
          </Link>
          <Link href="/inventario/areas" className="rounded-lg border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50">Áreas</Link>
          <Link href="/inventario/mantenimientos" className="rounded-lg border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50">Mantenimientos</Link>
          <Link href="/documentos" className="rounded-lg border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50">Actas e informes</Link>
          <Link href="/inventario?garantia=por-vencer" className="rounded-lg border border-slate-300 px-3 py-2 font-medium hover:bg-slate-50">
            Garantías por vencer{warrantySoon > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-xs text-white">{warrantySoon}</span>}
          </Link>
        </div>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-48">
          <Select label="Empresa" name="empresa" defaultValue={empresa}>
            <option value="">Todas</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </div>
        <div className="w-full sm:w-44">
          <Select label="Estado" name="estado" defaultValue={param(sp.estado)}>
            <option value="">Activos (sin bajas)</option>
            <option value="todos">Todos</option>
            {ASSET_STATUSES.map((st) => <option key={st} value={st}>{ASSET_STATUS_LABEL[st]}</option>)}
          </Select>
        </div>
        <div className="w-full sm:w-48">
          <Select label="Tipo" name="tipo" defaultValue={tipo}>
            <option value="">Todos</option>
            {types.map((t) => <option key={t.type} value={t.type}>{t.type}</option>)}
          </Select>
        </div>
        <div className="w-full sm:w-40">
          <Select label="Asignación" name="persona" defaultValue={persona === "sin" ? "sin" : ""}>
            <option value="">Todos</option>
            <option value="sin">Sin asignar</option>
          </Select>
        </div>
        <div className="w-full sm:w-60"><Field label="Buscar" name="q" defaultValue={q} placeholder="Código, serial, marca o persona" /></div>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </form>

      <Card className="overflow-x-auto p-0 sm:p-0">
        {assets.length === 0 ? (
          <p className="p-6 text-sm text-slate-600">No hay elementos con estos filtros.</p>
        ) : (
          <table className="rtable w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Elemento</th>
                <th className="px-4 py-3">Serial</th>
                {!empresa && <th className="px-4 py-3">Empresa</th>}
                <th className="px-4 py-3">Lo tiene</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Tickets</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {assets.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td data-label="Código" className="px-4 py-3"><Link href={`/inventario/${a.id}`} className="font-medium text-blue-700 hover:underline">{a.assetTag}</Link></td>
                  <td data-label="Elemento" className="px-4 py-3">
                    {a.type}
                    <span className="block text-xs text-slate-500">{[a.hostname, a.brand, a.model].filter(Boolean).join(" · ")}</span>
                    {a.area && <span className="block text-xs text-slate-500">Área: {a.area.name}</span>}
                    {(() => {
                      const w = a.status === "DADO_DE_BAJA" ? null : warrantyInfo(a.warrantyUntil);
                      return w && w.state !== "VIGENTE" ? <span className={`block text-xs font-medium ${w.state === "VENCIDA" ? "text-red-700" : "text-amber-700"}`}>{warrantyText(w)}</span> : null;
                    })()}
                    {a.parent && <Link href={`/inventario/${a.parent.id}`} className="block text-xs text-blue-700 hover:underline">↳ parte de {a.parent.assetTag}</Link>}
                    {a._count.components > 0 && <span className="block text-xs text-slate-500">{a._count.components} elemento(s) asociado(s)</span>}
                    {a.ocs?.lastSeenAt && a.ocs.lastSeenAt.getTime() < staleBefore && <span className="block text-xs font-medium text-red-700">Sin reporte de OCS hace {daysSince(a.ocs.lastSeenAt)} días</span>}
                  </td>
                  <td data-label="Serial" className="px-4 py-3 text-slate-600">{a.serialNumber ?? "—"}</td>
                  {!empresa && <td data-label="Empresa" className="px-4 py-3">{a.company.name}</td>}
                  <td data-label="Lo tiene" className="px-4 py-3">
                    {a.assignedTo ? (
                      <Link href={`/inventario?persona=${a.assignedTo.id}&estado=todos`} className="hover:underline">
                        {a.assignedTo.name}
                        {a.assignedTo.jobTitle && <span className="block text-xs text-slate-500">{a.assignedTo.jobTitle}</span>}
                      </Link>
                    ) : (
                      <span className="text-slate-500">{a.location ?? "—"}</span>
                    )}
                  </td>
                  <td data-label="Estado" className="px-4 py-3"><AssetStatusBadge status={a.status} /></td>
                  <td data-label="Tickets" className="px-4 py-3 text-slate-600">{a._count.tickets}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {total > PAGE_SIZE && (
        <div className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={qs(page - 1)} className="text-blue-700 hover:underline">← Anterior</Link>}
          <span className="text-slate-600">Página {page} de {Math.ceil(total / PAGE_SIZE)} · {total} elementos</span>
          {page * PAGE_SIZE < total && <Link href={qs(page + 1)} className="text-blue-700 hover:underline">Siguiente →</Link>}
        </div>
      )}

      <Card>
        <h2 className="mb-1 font-semibold">Registrar elemento</h2>
        {!formCompany ? (
          <form method="get" className="mt-3 flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-64">
              <Select label="¿De qué empresa es el elemento?" name="empresa" required defaultValue="">
                <option value="" disabled>Elija la empresa</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
            <Button type="submit" variant="secondary">Continuar</Button>
          </form>
        ) : (
          <>
            <p className="mb-4 text-sm text-slate-600">Empresa: {formCompany.name}</p>
            <ActionForm action={createAssetAction}>
              <input type="hidden" name="companyId" value={formCompany.id} />
              <AssetFields />
              <div className="sm:w-80">
                <Select label="Asignar a (opcional)" name="assignedToId" defaultValue="">
                  <option value="">Queda en bodega</option>
                  {holders.map((h) => <option key={h.id} value={h.id}>{h.name} · {h.documentNumber}</option>)}
                </Select>
              </div>
              <SubmitButton>Registrar elemento</SubmitButton>
            </ActionForm>
          </>
        )}
      </Card>
    </div>
  );
}
