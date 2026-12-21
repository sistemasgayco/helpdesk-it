import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { canSeePurchases, toDecideWhere, visiblePurchasesWhere } from "@/lib/purchases/access";
import { OPEN_PURCHASE_STATUSES, PURCHASE_KIND_LABEL, PURCHASE_STATUSES, PURCHASE_STATUS_LABEL, money, parsePurchaseStatus } from "@/lib/purchases/labels";
import { Button, Card, Select } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { PurchaseStatusBadge } from "./badges";

export const metadata = { title: "Compras · Helpdesk IT" };

const PAGE_SIZE = 50;
const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" });
const param = (v: string | string[] | undefined, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export default async function PurchasesPage(props: PageProps<"/compras">) {
  const s = await requireUser();
  if (!(await canSeePurchases(s.user))) redirect("/panel?sin-permiso=1");
  const scope = visiblePurchasesWhere(s.user);
  const mine = toDecideWhere(s.user);
  const staff = isStaff(s.user.role);
  const sp = await props.searchParams;

  const companies = await db.company.findMany({
    where: { active: true, ...(staff ? {} : { memberships: { some: { userId: s.user.id } } }) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const empresa = companies.some((c) => c.id === param(sp.empresa)) ? param(sp.empresa) : "";
  // Gerencia y directores entran directo a lo que tienen por decidir.
  const pendingMine = await db.purchaseRequest.count({ where: mine });
  const estadoRaw = param(sp.estado) || (pendingMine > 0 || !staff ? "por-decidir" : "abiertas");
  const estado = parsePurchaseStatus(estadoRaw);
  const page = Math.max(1, Math.min(1000, Number(param(sp.pagina)) || 1));

  const where: Prisma.PurchaseRequestWhereInput = {
    AND: [
      scope,
      empresa ? { companyId: empresa } : {},
      estado ? { status: estado } : estadoRaw === "abiertas" ? { status: { in: OPEN_PURCHASE_STATUSES } } : estadoRaw === "por-decidir" ? mine : {},
    ],
  };
  const [total, list] = await Promise.all([
    db.purchaseRequest.count({ where }),
    db.purchaseRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, number: true, title: true, kind: true, status: true, total: true, createdAt: true,
        company: { select: { name: true } },
        requester: { select: { name: true } },
        ticket: { select: { id: true, number: true } },
        _count: { select: { attachments: true } },
      },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Compras y repuestos</h1>
          <p className="text-slate-600">
            {pendingMine ? `Tiene ${pendingMine} solicitud(es) esperando su decisión.` : s.user.canApprovePurchases ? "Usted aprueba como Gerencia. No tiene solicitudes pendientes." : "Solicitudes de compra con su cotización, aprobación del director de área (si aplica) y de Gerencia."}
          </p>
        </div>
        {staff && <Link href="/compras/nueva" className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">Nueva solicitud</Link>}
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3">
        {companies.length > 1 && (
          <div className="w-full sm:w-48">
            <Select label="Empresa" name="empresa" defaultValue={empresa}>
              <option value="">Todas</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
        )}
        <div className="w-full sm:w-56">
          <Select label="Estado" name="estado" defaultValue={estadoRaw}>
            <option value="por-decidir">Por decidir (mías)</option>
            <option value="abiertas">En curso</option>
            <option value="todas">Todas</option>
            {PURCHASE_STATUSES.map((st) => <option key={st} value={st}>{PURCHASE_STATUS_LABEL[st]}</option>)}
          </Select>
        </div>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </form>

      <Card className="overflow-x-auto p-0 sm:p-0">
        {list.length === 0 ? (
          <p className="p-6 text-sm text-slate-600">No hay solicitudes con estos filtros.</p>
        ) : (
          <table className="rtable w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">OC</th>
                <th className="px-4 py-3">Solicitud</th>
                <th className="px-4 py-3">Empresa</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Solicitó</th>
                <th className="px-4 py-3">Fecha</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td data-label="OC" className="px-4 py-3 text-slate-500">OC-{p.number}</td>
                  <td data-label="Solicitud" className="px-4 py-3">
                    <Link href={`/compras/${p.id}`} className="font-medium text-blue-700 hover:underline">{p.title}</Link>
                    <span className="block text-xs text-slate-500">
                      {PURCHASE_KIND_LABEL[p.kind]}{p.ticket && ` · ticket #${p.ticket.number}`} · {p._count.attachments} archivo(s)
                    </span>
                  </td>
                  <td data-label="Empresa" className="px-4 py-3">{p.company.name}</td>
                  <td data-label="Total" className="whitespace-nowrap px-4 py-3 font-medium">{money.format(Number(p.total))}</td>
                  <td data-label="Estado" className="px-4 py-3"><PurchaseStatusBadge status={p.status} /></td>
                  <td data-label="Solicitó" className="px-4 py-3 text-slate-600">{p.requester.name}</td>
                  <td data-label="Fecha" className="whitespace-nowrap px-4 py-3 text-slate-500">{fmt.format(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {total > PAGE_SIZE && (
        <p className="text-sm text-slate-600">
          Página {page} de {Math.ceil(total / PAGE_SIZE)} ·{" "}
          {page * PAGE_SIZE < total && <Link href={`/compras?estado=${estadoRaw}&empresa=${empresa}&pagina=${page + 1}`} className="text-blue-700 hover:underline">Siguiente →</Link>}
        </p>
      )}
    </div>
  );
}
