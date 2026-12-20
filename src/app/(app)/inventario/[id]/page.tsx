import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { assignAssetAction, changeAssetStatusAction, returnAssetAction, updateAssetAction } from "@/lib/inventory/actions";
import { ASSET_STATUSES, ASSET_STATUS_LABEL } from "@/lib/inventory/labels";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field, Select } from "@/components/ui";
import { StatusBadge } from "../../tickets/badges";
import { AssetFields, AssetStatusBadge } from "../asset-ui";

export const metadata = { title: "Elemento · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });
const fday = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" });
const money = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });

function eventText(type: string, from: string | null, to: string | null) {
  switch (type) {
    case "CREADO": return "registró el elemento";
    case "ASIGNADO": return from ? `lo reasignó de ${from} a ${to}` : `lo asignó a ${to}`;
    case "DEVUELTO": return `registró la devolución de ${from ?? "—"} (queda ${to?.toLowerCase()})`;
    case "ESTADO": return `cambió el estado de «${from}» a «${to}»`;
    case "EDITADO": return "editó los datos";
    default: return type;
  }
}

export default async function AssetPage(props: PageProps<"/inventario/[id]">) {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/mis-elementos");
  const { id } = await props.params;
  if (!/^[a-z0-9]{20,40}$/.test(id)) notFound();
  const asset = await db.asset.findFirst({
    where: { id, company: { active: true } },
    include: {
      company: { select: { id: true, name: true } },
      assignedTo: { select: { id: true, name: true, documentNumber: true, jobTitle: true, email: true } },
      purchaseRequest: { select: { id: true, number: true, title: true } },
      events: { orderBy: { createdAt: "desc" }, include: { actor: { select: { name: true } } } },
      tickets: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, number: true, title: true, status: true, createdAt: true } },
    },
  });
  if (!asset) notFound();

  const holders = await db.user.findMany({
    where: {
      active: true,
      id: { not: asset.assignedToId ?? undefined },
      OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId: asset.companyId } } }],
    },
    select: { id: true, name: true, documentNumber: true },
    orderBy: { name: "asc" },
  });
  const retired = asset.status === "DADO_DE_BAJA";

  return (
    <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
      <div className="space-y-6 lg:col-span-2">
        <div>
          <Link href="/inventario" className="text-sm text-blue-700 hover:underline">← Inventario</Link>
          <h1 className="mt-2 text-2xl font-bold">{asset.assetTag} <span className="font-normal text-slate-500">· {asset.type}</span></h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <AssetStatusBadge status={asset.status} />
            <span>· {asset.company.name}</span>
          </div>
        </div>

        <Card>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
            {[
              ["Marca / modelo", [asset.brand, asset.model].filter(Boolean).join(" ") || "—"],
              ["Serial", asset.serialNumber ?? "—"],
              ["Ubicación", asset.location ?? "—"],
              ["Proveedor", asset.supplier ?? "—"],
              ["Fecha de compra", asset.purchaseDate ? fday.format(asset.purchaseDate) : "—"],
              ["Garantía hasta", asset.warrantyUntil ? fday.format(asset.warrantyUntil) : "—"],
              ["Costo", asset.cost ? money.format(Number(asset.cost)) : "—"],
            ].map(([k, val]) => (
              <div key={k}><dt className="text-xs uppercase text-slate-500">{k}</dt><dd className="break-words">{val}</dd></div>
            ))}
            {asset.purchaseRequest && (
              <div><dt className="text-xs uppercase text-slate-500">Compra</dt><dd><Link href={`/compras/${asset.purchaseRequest.id}`} className="text-blue-700 hover:underline">OC-{asset.purchaseRequest.number}</Link></dd></div>
            )}
          </dl>
          {asset.notes && <p className="mt-4 whitespace-pre-wrap break-words text-sm text-slate-700">{asset.notes}</p>}
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-blue-700">Editar datos</summary>
            <ActionForm action={updateAssetAction} className="mt-3 space-y-4">
              <input type="hidden" name="assetId" value={asset.id} />
              <AssetFields v={asset} />
              <SubmitButton variant="secondary">Guardar</SubmitButton>
            </ActionForm>
          </details>
        </Card>

        <div>
          <h2 className="mb-2 font-semibold">Historial</h2>
          <ul className="space-y-1 text-sm">
            {asset.events.map((e) => (
              <li key={e.id} className="text-slate-600">
                <span className="text-xs text-slate-500">{fmt.format(e.createdAt)}</span> · <strong>{e.actor.name}</strong> {eventText(e.type, e.fromValue, e.toValue)}
                {e.note && <span className="block pl-4 text-xs text-slate-500">“{e.note}”</span>}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="mb-2 font-semibold">Tickets de este elemento</h2>
          {asset.tickets.length === 0 ? (
            <p className="text-sm text-slate-500">Ninguno.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {asset.tickets.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/tickets/${t.id}`} className="text-blue-700 hover:underline">#{t.number} {t.title}</Link>
                  <StatusBadge status={t.status} />
                  <span className="text-xs text-slate-500">{fday.format(t.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <aside className="space-y-6">
        <Card>
          <h2 className="font-semibold">¿Quién lo tiene?</h2>
          {asset.assignedTo ? (
            <div className="mt-2 text-sm">
              <p className="font-medium">{asset.assignedTo.name}</p>
              <p className="text-slate-500">Doc. {asset.assignedTo.documentNumber}</p>
              {asset.assignedTo.jobTitle && <p className="text-slate-500">{asset.assignedTo.jobTitle}</p>}
              <Link href={`/inventario?persona=${asset.assignedTo.id}&estado=todos`} className="text-xs text-blue-700 hover:underline">Ver todos sus elementos</Link>
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-500">Nadie. {asset.location && `Ubicación: ${asset.location}.`}</p>
          )}

          {!retired && holders.length > 0 && (
            <ActionForm action={assignAssetAction} className="mt-4 space-y-2 border-t pt-4">
              <input type="hidden" name="assetId" value={asset.id} />
              <Select label={asset.assignedTo ? "Reasignar a" : "Asignar a"} name="userId" required defaultValue="">
                <option value="" disabled>Elija la persona</option>
                {holders.map((h) => <option key={h.id} value={h.id}>{h.name} · {h.documentNumber}</option>)}
              </Select>
              <Field label="Nota (opcional)" name="note" maxLength={500} placeholder="Ej.: entrega con cargador" />
              <SubmitButton className="w-full">{asset.assignedTo ? "Reasignar" : "Asignar"}</SubmitButton>
            </ActionForm>
          )}

          {asset.assignedTo && (
            <ActionForm action={returnAssetAction} className="mt-4 space-y-2 border-t pt-4">
              <input type="hidden" name="assetId" value={asset.id} />
              <Select label="Registrar devolución: queda" name="status" defaultValue="EN_BODEGA">
                <option value="EN_BODEGA">En bodega</option>
                <option value="EN_REPARACION">En reparación</option>
              </Select>
              <Field label="Nota (opcional)" name="note" maxLength={500} />
              <SubmitButton variant="secondary" className="w-full">Registrar devolución</SubmitButton>
            </ActionForm>
          )}
        </Card>

        <Card>
          <h2 className="mb-2 font-semibold">Cambiar estado</h2>
          <ActionForm action={changeAssetStatusAction} className="space-y-2">
            <input type="hidden" name="assetId" value={asset.id} />
            <Select name="status" aria-label="Estado" defaultValue={asset.status}>
              {ASSET_STATUSES.map((st) => <option key={st} value={st}>{ASSET_STATUS_LABEL[st]}</option>)}
            </Select>
            <Field label="Motivo (opcional)" name="note" maxLength={500} />
            <SubmitButton variant="secondary" className="w-full">Guardar estado</SubmitButton>
          </ActionForm>
          <p className="mt-2 text-xs text-slate-500">Para dar de baja un elemento, primero registre su devolución.</p>
        </Card>
      </aside>
    </div>
  );
}
