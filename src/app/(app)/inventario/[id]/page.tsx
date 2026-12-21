import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { addComponentAction, assignAssetAction, changeAssetStatusAction, removeComponentAction, returnAssetAction, updateAssetAction } from "@/lib/inventory/actions";
import { ASSET_STATUSES, ASSET_STATUS_LABEL, COMPONENT_TYPES, assetLabel } from "@/lib/inventory/labels";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, Select } from "@/components/ui";
import { StatusBadge } from "../../tickets/badges";
import { AssetFields, AssetStatusBadge } from "../asset-ui";
import { STALE_DAYS, daysSince, suggestionsFor } from "@/lib/ocs/sync";
import { setAssetAreaAction } from "@/lib/ocs/actions";
import { createDocumentAction } from "@/lib/documents/actions";
import { attachInvoiceAction } from "@/lib/inventory/actions";
import { warrantyInfo, warrantyText } from "@/lib/inventory/warranty";
import { ACCEPT } from "@/lib/files";
import { DOC_META, DOC_STATUS_LABEL, docNumber } from "@/lib/documents/labels";
import { lastPreventiveByAsset, nowDate, preventiveState } from "@/lib/documents/access";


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
    case "OCS": return "actualizó los datos técnicos";
    case "COMPONENTE": return to ? `lo asoció a / le agregó: ${to}` : `lo quitó de / le quitó: ${from ?? "—"}`;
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
      purchaseRequest: { select: { id: true, number: true, title: true, attachments: { where: { kind: "FACTURA" }, select: { id: true, fileName: true } } } },
      attachments: { orderBy: { createdAt: "desc" }, select: { id: true, fileName: true, createdAt: true, uploadedBy: { select: { name: true } } } },
      area: { select: { id: true, name: true } },
      ocs: true,
      parent: { select: { id: true, assetTag: true, type: true, hostname: true } },
      components: { orderBy: [{ type: "asc" }, { assetTag: "asc" }], select: { id: true, assetTag: true, type: true, brand: true, model: true, serialNumber: true, status: true } },
      documents: { orderBy: { createdAt: "desc" }, take: 30, select: { id: true, type: true, number: true, status: true, maintenanceKind: true, createdAt: true, person: { select: { name: true } } } },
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
  const areas = await db.area.findMany({ where: { companyId: asset.companyId, OR: [{ active: true }, { id: asset.areaId ?? undefined }] }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const sugg = asset.ocs && !retired ? await suggestionsFor(asset.companyId, asset.ocs) : null;
  const suggestPeople = sugg?.people.filter((p) => p.id !== asset.assignedToId) ?? [];
  const suggestAreas = sugg?.areas.filter((a) => a.id !== asset.areaId) ?? [];
  const staleDays = asset.ocs?.lastSeenAt ? daysSince(asset.ocs.lastSeenAt) : null;
  const isComponent = !!asset.parent;
  const warranty = retired ? null : warrantyInfo(asset.warrantyUntil);
  const prev = isComponent ? null : preventiveState((await lastPreventiveByAsset([asset.id])).get(asset.id) ?? null, nowDate());
  // Elementos sueltos de la misma empresa que se pueden asociar a este equipo.
  const candidates = isComponent || retired ? [] : await db.asset.findMany({
    where: {
      companyId: asset.companyId, id: { not: asset.id }, parentId: null, status: { not: "DADO_DE_BAJA" },
      hostname: null, ocs: null, components: { none: {} },
      OR: [{ assignedToId: null }, ...(asset.assignedToId ? [{ assignedToId: asset.assignedToId }] : [])],
    },
    select: { id: true, assetTag: true, type: true, brand: true, model: true },
    orderBy: [{ type: "asc" }, { assetTag: "asc" }],
    take: 300,
  });

  return (
    <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
      <div className="space-y-6 lg:col-span-2">
        <div>
          <Link href="/inventario" className="text-sm text-blue-700 hover:underline">← Inventario</Link>
          <h1 className="mt-2 text-2xl font-bold">{asset.assetTag} <span className="font-normal text-slate-500">· {asset.type}</span></h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <AssetStatusBadge status={asset.status} />
            <span>· {asset.company.name}</span>
            {asset.area && <span>· {asset.area.name}</span>}
            {asset.hostname && <span>· {asset.hostname}</span>}
            {asset.ocs && <span className="rounded bg-slate-100 px-1.5 text-xs">OCS</span>}
          </div>
          {asset.parent && (
            <p className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
              Es parte del equipo <Link href={`/inventario/${asset.parent.id}`} className="font-medium underline">{asset.parent.assetTag}{asset.parent.hostname && asset.parent.hostname !== asset.parent.assetTag ? ` (${asset.parent.hostname})` : ""}</Link>: se asigna y se devuelve junto con él.
            </p>
          )}
        </div>

        <Card>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
            {[
              ["Marca / modelo", [asset.brand, asset.model].filter(Boolean).join(" ") || "—"],
              ["Hostname", asset.hostname ?? "—"],
              ["Serial", asset.serialNumber ?? "—"],
              ["Ubicación", asset.location ?? "—"],
              ["Proveedor", asset.supplier ?? "—"],
              ["Fecha de compra", asset.purchaseDate ? fday.format(asset.purchaseDate) : "—"],
              ["N.º de factura", asset.invoiceNumber ?? "—"],
              ["Garantía", asset.warrantyStart || asset.warrantyUntil ? `${asset.warrantyStart ? fday.format(asset.warrantyStart) : "…"} – ${asset.warrantyUntil ? fday.format(asset.warrantyUntil) : "…"}` : "—"],
              ["Costo", asset.cost ? money.format(Number(asset.cost)) : "—"],
            ].map(([k, val]) => (
              <div key={k}><dt className="text-xs uppercase text-slate-500">{k}</dt><dd className="break-words">{val}</dd></div>
            ))}
            {asset.purchaseRequest && (
              <div><dt className="text-xs uppercase text-slate-500">Compra</dt><dd><Link href={`/compras/${asset.purchaseRequest.id}`} className="text-blue-700 hover:underline">OC-{asset.purchaseRequest.number}</Link></dd></div>
            )}
          </dl>
          {warranty && warranty.state !== "VIGENTE" && (
            <p className={`mt-4 rounded-lg px-3 py-2 text-sm font-medium ${warranty.state === "VENCIDA" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>{warrantyText(warranty)}</p>
          )}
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

        {!isComponent && (
          <Card>
            <h2 className="font-semibold">Elementos del equipo</h2>
            <p className="text-xs text-slate-500">Monitor, teclado, mouse y demás. Van con el equipo: quien tenga el equipo, los tiene.</p>
            {asset.components.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">Sin elementos asociados.</p>
            ) : (
              <ul className="mt-3 divide-y text-sm">
                {asset.components.map((c) => (
                  <li key={c.id} className="py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link href={`/inventario/${c.id}`} className="text-blue-700 hover:underline">{assetLabel(c)}</Link>
                      <span className="flex items-center gap-2">
                        {c.serialNumber && <span className="text-xs text-slate-500">S/N {c.serialNumber}</span>}
                        <AssetStatusBadge status={c.status} />
                      </span>
                    </div>
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs text-blue-700">Quitar del equipo</summary>
                      <ActionForm action={removeComponentAction} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="componentId" value={c.id} />
                        <div className="w-60">
                          <Select label="Queda" name="status" defaultValue="EN_BODEGA">
                            {asset.assignedTo && <option value="CONSERVAR">Con {asset.assignedTo.name}, suelto</option>}
                            <option value="EN_BODEGA">En bodega</option>
                            <option value="EN_REPARACION">En reparación</option>
                            <option value="DADO_DE_BAJA">Dado de baja (dañado)</option>
                          </Select>
                        </div>
                        <div className="w-60"><Field label="Nota (opcional)" name="note" maxLength={500} /></div>
                        <SubmitButton variant="secondary">Quitar</SubmitButton>
                      </ActionForm>
                    </details>
                  </li>
                ))}
              </ul>
            )}
            {!retired && (
              <div className="mt-4 grid gap-4 border-t pt-4 md:grid-cols-2">
                <ActionForm action={addComponentAction} className="space-y-2">
                  <input type="hidden" name="parentId" value={asset.id} />
                  <h3 className="text-sm font-medium">Agregar un elemento nuevo</h3>
                  <Field label="Qué es" name="type" required maxLength={60} list="component-types" placeholder="Monitor, teclado, mouse…" />
                  <datalist id="component-types">{COMPONENT_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Marca" name="brand" maxLength={60} />
                    <Field label="Modelo" name="model" maxLength={80} />
                  </div>
                  <Field label="Serial" name="serialNumber" maxLength={80} />
                  <Field label="Código (opcional)" name="assetTag" maxLength={40} hint={`Si lo deja vacío: ${asset.assetTag.slice(0, 32)}-MON1, -TEC1…`} />
                  <SubmitButton variant="secondary">Agregar al equipo</SubmitButton>
                </ActionForm>
                <ActionForm action={addComponentAction} className="space-y-2">
                  <input type="hidden" name="parentId" value={asset.id} />
                  <h3 className="text-sm font-medium">Asociar uno ya registrado</h3>
                  {candidates.length === 0 ? (
                    <p className="text-sm text-slate-500">No hay elementos sueltos de {asset.company.name} para asociar.</p>
                  ) : (
                    <>
                      <Select label="Elemento" name="componentId" required defaultValue="">
                        <option value="" disabled>Elija…</option>
                        {candidates.map((c) => <option key={c.id} value={c.id}>{assetLabel(c)}</option>)}
                      </Select>
                      <SubmitButton variant="secondary">Asociar al equipo</SubmitButton>
                    </>
                  )}
                </ActionForm>
              </div>
            )}
          </Card>
        )}

        <Card>
          <h2 className="font-semibold">Factura de compra</h2>
          <p className="text-xs text-slate-500">
            {[asset.invoiceNumber && `Factura ${asset.invoiceNumber}`, asset.supplier, asset.purchaseDate && fday.format(asset.purchaseDate), asset.cost && money.format(Number(asset.cost))].filter(Boolean).join(" · ") || "Sin datos de factura: complételos en «Editar datos»."}
          </p>
          {asset.attachments.length + (asset.purchaseRequest?.attachments.length ?? 0) > 0 ? (
            <ul className="mt-3 space-y-1 text-sm">
              {asset.attachments.map((f) => (
                <li key={f.id}><a href={`/api/archivos/${f.id}`} target="_blank" className="text-blue-700 hover:underline">{f.fileName}</a> <span className="text-xs text-slate-500">· {f.uploadedBy.name}, {fday.format(f.createdAt)}</span></li>
              ))}
              {asset.purchaseRequest?.attachments.map((f) => (
                <li key={f.id}><a href={`/api/archivos/${f.id}`} target="_blank" className="text-blue-700 hover:underline">{f.fileName}</a> <span className="text-xs text-slate-500">· de la compra OC-{asset.purchaseRequest!.number}</span></li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-500">Sin factura adjunta.</p>
          )}
          <ActionForm action={attachInvoiceAction} className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3">
            <input type="hidden" name="assetId" value={asset.id} />
            <label className="block text-sm">
              <span className="text-slate-700">Adjuntar factura (PDF o imagen, máx. 10 MB)</span>
              <input type="file" name="files" accept={ACCEPT} multiple required className="mt-1 block w-full text-sm" />
            </label>
            <SubmitButton variant="secondary">Adjuntar</SubmitButton>
          </ActionForm>
        </Card>

        {!isComponent && (
          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">Actas y mantenimientos</h2>
              {prev && !retired && (
                <span className={`text-xs ${prev.state === "VENCIDO" || prev.state === "SIN_REGISTRO" ? "font-semibold text-red-700" : prev.state === "PRONTO" ? "font-semibold text-amber-700" : "text-slate-500"}`}>
                  {prev.last ? `Preventivo: último ${fday.format(prev.last)} · próximo ${fday.format(prev.next!)}` : "Sin mantenimiento preventivo registrado"}
                </span>
              )}
            </div>
            {asset.documents.length > 0 ? (
              <ul className="mt-3 divide-y text-sm">
                {asset.documents.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link href={`/documentos/${d.id}`} className="text-blue-700 hover:underline">
                      {DOC_META[d.type].short}{d.maintenanceKind === "CORRECTIVO" ? " correctivo" : ""} · {docNumber(d.type, d.number)}
                    </Link>
                    <span className="flex items-center gap-2 text-xs text-slate-500">{d.person?.name} · {fday.format(d.createdAt)} <Badge>{DOC_STATUS_LABEL[d.status]}</Badge></span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500">Sin documentos.</p>
            )}
            {!retired && (
              <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
                <ActionForm action={createDocumentAction} className="">
                  <input type="hidden" name="assetId" value={asset.id} />
                  <input type="hidden" name="type" value="ACTA_ENTREGA" />
                  <SubmitButton variant="secondary">Nueva acta de entrega</SubmitButton>
                </ActionForm>
                <ActionForm action={createDocumentAction} className="">
                  <input type="hidden" name="assetId" value={asset.id} />
                  <input type="hidden" name="type" value="MANTENIMIENTO" />
                  <input type="hidden" name="kind" value="PREVENTIVO" />
                  <SubmitButton variant="secondary">Mantenimiento preventivo</SubmitButton>
                </ActionForm>
              </div>
            )}
          </Card>
        )}

        {asset.ocs && (
          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">Datos de OCS Inventory</h2>
              <span className={`text-xs ${staleDays !== null && staleDays > STALE_DAYS ? "font-semibold text-red-700" : "text-slate-500"}`}>
                {asset.ocs.lastSeenAt ? `Último reporte: ${fmt.format(asset.ocs.lastSeenAt)}${staleDays !== null && staleDays > STALE_DAYS ? ` (hace ${staleDays} días)` : ""}` : "Sin fecha de reporte"}
              </span>
            </div>
            <dl className="mt-3 grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
              {[
                ["Sistema operativo", asset.ocs.os],
                ["Procesador", asset.ocs.cpu],
                ["Memoria RAM", asset.ocs.ramMb ? `${(asset.ocs.ramMb / 1024).toFixed(asset.ocs.ramMb % 1024 ? 1 : 0)} GB` : null],
                ["Disco", asset.ocs.diskGb ? `${asset.ocs.diskGb} GB` : null],
                ["IP", asset.ocs.ipAddress],
                ["MAC", asset.ocs.macAddress],
                ["Último usuario de Windows", asset.ocs.lastUser],
                ["Dominio", asset.ocs.domain],
                ["TAG", asset.ocs.tag],
              ].map(([k, v]) => (
                <div key={k}><dt className="text-xs uppercase text-slate-500">{k}</dt><dd className="break-words">{v ?? "—"}</dd></div>
              ))}
            </dl>
            {asset.ocs.description && <p className="mt-3 text-sm text-slate-700"><span className="text-xs uppercase text-slate-500">Descripción: </span>{asset.ocs.description}</p>}
          </Card>
        )}

        <div>
          <h2 className="mb-2 font-semibold">Historial</h2>
          <ul className="space-y-1 text-sm">
            {asset.events.map((e) => (
              <li key={e.id} className="text-slate-600">
                <span className="text-xs text-slate-500">{fmt.format(e.createdAt)}</span> · <strong>{e.actor?.name ?? "OCS Inventory"}</strong> {eventText(e.type, e.fromValue, e.toValue)}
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

          {isComponent && <p className="mt-3 text-xs text-slate-500">Se asigna junto con el equipo {asset.parent?.assetTag}.</p>}
          {!isComponent && asset.components.length > 0 && (
            <p className="mt-3 text-xs text-slate-500">Al asignarlo o devolverlo, sus {asset.components.length} elemento(s) van con él.</p>
          )}

          {!isComponent && !retired && holders.length > 0 && (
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

          {!isComponent && asset.assignedTo && (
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

        {(suggestPeople.length > 0 || suggestAreas.length > 0) && (
          <Card className="border-amber-300 bg-amber-50">
            <h2 className="font-semibold">Sugerencia según OCS</h2>
            <p className="mt-1 text-xs text-slate-600">Por el TAG, la descripción o el usuario de Windows del equipo. Confirme antes de aplicar.</p>
            {suggestPeople.map((p) => (
              <ActionForm key={p.id} action={assignAssetAction} className="mt-3 space-y-1">
                <input type="hidden" name="assetId" value={asset.id} />
                <input type="hidden" name="userId" value={p.id} />
                <input type="hidden" name="note" value={`Sugerido por OCS (${p.why})`} />
                <p className="text-sm"><strong>{p.name}</strong> <span className="text-xs text-slate-500">· {p.why}</span></p>
                <SubmitButton variant="secondary" className="w-full">Asignar a {p.name}</SubmitButton>
              </ActionForm>
            ))}
            {suggestAreas.map((a) => (
              <ActionForm key={a.id} action={setAssetAreaAction} className="mt-3">
                <input type="hidden" name="assetId" value={asset.id} />
                <input type="hidden" name="areaId" value={a.id} />
                <SubmitButton variant="secondary" className="w-full">Poner en el área {a.name}</SubmitButton>
              </ActionForm>
            ))}
          </Card>
        )}

        <Card>
          <h2 className="mb-2 font-semibold">Área</h2>
          {areas.length === 0 ? (
            <p className="text-sm text-slate-500">{asset.company.name} no tiene áreas. <Link href="/inventario/areas" className="text-blue-700 hover:underline">Crear áreas</Link></p>
          ) : (
            <ActionForm action={setAssetAreaAction} className="space-y-2">
              <input type="hidden" name="assetId" value={asset.id} />
              <Select name="areaId" aria-label="Área" defaultValue={asset.areaId ?? ""}>
                <option value="">Sin área</option>
                {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
              <SubmitButton variant="secondary" className="w-full">Guardar área</SubmitButton>
            </ActionForm>
          )}
        </Card>

        {!isComponent && <Card>
          <h2 className="mb-2 font-semibold">Cambiar estado</h2>
          <ActionForm action={changeAssetStatusAction} className="space-y-2">
            <input type="hidden" name="assetId" value={asset.id} />
            <Select name="status" aria-label="Estado" defaultValue={asset.status}>
              {ASSET_STATUSES.map((st) => <option key={st} value={st}>{ASSET_STATUS_LABEL[st]}</option>)}
            </Select>
            <Field label="Motivo (opcional)" name="note" maxLength={500} />
            <SubmitButton variant="secondary" className="w-full">Guardar estado</SubmitButton>
          </ActionForm>
          <p className="mt-2 text-xs text-slate-500">Para dar de baja un elemento, primero registre su devolución. Un elemento dado de baja queda inactivo: la sincronización con OCS no lo reactiva.</p>
        </Card>}
      </aside>
    </div>
  );
}
