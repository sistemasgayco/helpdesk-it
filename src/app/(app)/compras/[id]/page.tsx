import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { decisionStage, findVisiblePurchase } from "@/lib/purchases/access";
import { addPurchaseFilesAction, advancePurchaseAction, decidePurchaseAction } from "@/lib/purchases/actions";
import { createAssetAction } from "@/lib/inventory/actions";
import { PURCHASE_KIND_LABEL, money } from "@/lib/purchases/labels";
import { ACCEPT } from "@/lib/files";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Card, Field, Select } from "@/components/ui";
import { PurchaseStatusBadge } from "../badges";
import { StatusBadge } from "../../tickets/badges";
import { AssetFields } from "../../inventario/asset-ui";

export const metadata = { title: "Solicitud de compra · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });
const textareaCls = "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-base shadow-sm sm:text-sm";
const KIND_LABEL = { COTIZACION: "Cotización", FACTURA: "Factura", OTRO: "Archivo" } as const;
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export default async function PurchasePage(props: PageProps<"/compras/[id]">) {
  const s = await requireUser();
  const { id } = await props.params;
  const pr = await findVisiblePurchase(s.user, id);
  if (!pr) notFound();
  const staff = isStaff(s.user.role);
  const stage = decisionStage(s.user, pr);
  const decide = stage !== null;
  const pendingAny = pr.status === "PENDIENTE" || pr.status === "PENDIENTE_DIRECTOR";
  const quotes = pr.attachments.filter((a) => a.kind === "COTIZACION");
  const holders = staff && (pr.status === "COMPRADA" || pr.status === "RECIBIDA")
    ? await db.user.findMany({
        where: { active: true, OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId: pr.companyId } } }] },
        select: { id: true, name: true, documentNumber: true },
        orderBy: { name: "asc" },
      })
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
      <div className="space-y-6 lg:col-span-2">
        <div>
          <Link href="/compras" className="text-sm text-blue-700 hover:underline">← Compras</Link>
          <h1 className="mt-2 text-2xl font-bold"><span className="text-slate-400">OC-{pr.number}</span> {pr.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <PurchaseStatusBadge status={pr.status} />
            <span>· {PURCHASE_KIND_LABEL[pr.kind]}</span>
            <span>· {pr.company.name}</span>
            <span>· Solicitó {pr.requester.name}, {fmt.format(pr.createdAt)}</span>
          </div>
        </div>

        {pr.ticket && (
          <Card>
            <p className="text-xs font-medium uppercase text-slate-500">Ticket</p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
              {staff ? <Link href={`/tickets/${pr.ticket.id}`} className="text-blue-700 hover:underline">#{pr.ticket.number} {pr.ticket.title}</Link> : <span>#{pr.ticket.number} {pr.ticket.title}</span>}
              <StatusBadge status={pr.ticket.status} />
              <span className="text-slate-500">· de {pr.ticket.requester.name}</span>
            </div>
          </Card>
        )}

        <Card>
          <p className="text-xs font-medium uppercase text-slate-500">Justificación</p>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm">{pr.justification}</p>
          {pr.supplier && <p className="mt-3 text-sm"><span className="text-slate-500">Proveedor sugerido:</span> {pr.supplier}</p>}
        </Card>

        <Card className="overflow-x-auto p-0 sm:p-0">
          <table className="rtable w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr><th className="px-4 py-3">Ítem</th><th className="px-4 py-3">Cantidad</th><th className="px-4 py-3">Unitario</th><th className="px-4 py-3">Subtotal</th></tr>
            </thead>
            <tbody className="divide-y">
              {pr.items.map((it) => (
                <tr key={it.id}>
                  <td data-label="Ítem" className="px-4 py-3">{it.description}</td>
                  <td data-label="Cantidad" className="px-4 py-3">{it.quantity}</td>
                  <td data-label="Unitario" className="whitespace-nowrap px-4 py-3">{money.format(Number(it.unitPrice))}</td>
                  <td data-label="Subtotal" className="whitespace-nowrap px-4 py-3">{money.format(Number(it.unitPrice) * it.quantity)}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold">
                <td className="px-4 py-3 max-md:hidden!" colSpan={3}>Total</td>
                <td data-label="Total" className="whitespace-nowrap px-4 py-3">{money.format(Number(pr.total))}</td>
              </tr>
            </tbody>
          </table>
        </Card>

        <Card>
          <h2 className="font-semibold">Cotizaciones y archivos</h2>
          <ul className="mt-2 divide-y text-sm">
            {pr.attachments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <a href={`/api/archivos/${a.id}`} target="_blank" rel="noopener" className="break-all text-blue-700 hover:underline">{a.fileName}</a>
                <span className="text-xs text-slate-500">
                  {KIND_LABEL[a.kind]} · {kb(a.size)} · {a.uploadedBy.name}
                  {pr.selectedQuoteId === a.id && <span className="ml-2 rounded bg-green-100 px-1.5 py-0.5 font-medium text-green-800">Elegida por Gerencia</span>}
                </span>
              </li>
            ))}
          </ul>
          {staff && pr.status !== "CANCELADA" && pr.status !== "RECHAZADA" && (
            <ActionForm action={addPurchaseFilesAction} className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3">
              <input type="hidden" name="purchaseId" value={pr.id} />
              <input type="file" name="files" multiple required accept={ACCEPT} aria-label="Archivo"
                className="w-full min-w-0 text-sm sm:w-auto sm:flex-1 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-4 file:py-2 file:text-blue-700" />
              <div className="w-40">
                <Select name="kind" aria-label="Tipo de archivo" defaultValue={pendingAny ? "COTIZACION" : "FACTURA"}>
                  {pendingAny && <option value="COTIZACION">Cotización</option>}
                  <option value="FACTURA">Factura</option>
                </Select>
              </div>
              <SubmitButton variant="secondary">Subir</SubmitButton>
            </ActionForm>
          )}
        </Card>

        {staff && (pr.status === "COMPRADA" || pr.status === "RECIBIDA") && (
          <Card>
            <h2 className="font-semibold">Registrar en el inventario</h2>
            {pr.assets.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {pr.assets.map((a) => (
                  <li key={a.id}><Link href={`/inventario/${a.id}`} className="text-blue-700 hover:underline">{a.assetTag}</Link> · {a.type} · {a.assignedTo?.name ?? "en bodega"}</li>
                ))}
              </ul>
            )}
            <details className="mt-3" open={pr.kind === "COMPRA" && pr.assets.length === 0}>
              <summary className="cursor-pointer text-sm text-blue-700">Agregar elemento comprado</summary>
              <ActionForm action={createAssetAction} className="mt-3 space-y-4">
                <input type="hidden" name="companyId" value={pr.companyId} />
                <input type="hidden" name="purchaseRequestId" value={pr.id} />
                <AssetFields v={{ supplier: pr.supplier, purchaseDate: pr.purchasedAt ?? new Date() }} />
                <div className="sm:w-80">
                  <Select label="Asignar a (opcional)" name="assignedToId" defaultValue={pr.ticket?.requester.id ?? ""}>
                    <option value="">Queda en bodega</option>
                    {holders.map((h) => <option key={h.id} value={h.id}>{h.name} · {h.documentNumber}</option>)}
                  </Select>
                </div>
                <SubmitButton variant="secondary">Registrar elemento</SubmitButton>
              </ActionForm>
            </details>
          </Card>
        )}
      </div>

      <aside className="space-y-6">
        <Card>
          <h2 className="font-semibold">Aprobaciones</h2>
          <ol className="mt-2 space-y-1 text-sm text-slate-600">
            {pr.directorId && (
              <li>1. Director de área: <strong>{pr.director?.name ?? "(sin director)"}</strong>{pr.status === "PENDIENTE_DIRECTOR" && " · esperando"}</li>
            )}
            <li>{pr.directorId ? "2. " : ""}Gerencia{pr.status === "PENDIENTE" && " · esperando"}</li>
          </ol>
          <ul className="mt-2 space-y-2 text-sm">
            {pr.approvals.map((a) => (
              <li key={a.id} className={`rounded-lg px-3 py-2 ${a.approved ? "bg-green-50 text-green-900" : "bg-red-50 text-red-900"}`}>
                <strong>{a.approver.name}</strong> {a.approved ? "aprobó" : "rechazó"} {a.stage === "DIRECTOR" ? "como director de área" : "por Gerencia"} · {fmt.format(a.decidedAt)}
                {a.comment && <span className="mt-1 block whitespace-pre-wrap break-words">“{a.comment}”</span>}
              </li>
            ))}
          </ul>

          {decide && (
            <ActionForm action={decidePurchaseAction} className="mt-4 space-y-3 border-t pt-4">
              <input type="hidden" name="purchaseId" value={pr.id} />
              <p className="text-sm font-medium">{stage === "DIRECTOR" ? "Su decisión como director de área (si aprueba, pasa a Gerencia)" : "Decisión de Gerencia"}</p>
              {stage === "GERENCIA" && quotes.length > 1 && (
                <Select label="Cotización elegida" name="quoteId" defaultValue="">
                  <option value="">Sin especificar</option>
                  {quotes.map((q) => <option key={q.id} value={q.id}>{q.fileName}</option>)}
                </Select>
              )}
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Comentario (obligatorio si rechaza)</span>
                <textarea name="comment" rows={3} maxLength={2000} className={textareaCls} />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" name="decision" value="aprobar">Aprobar</Button>
                <Button type="submit" name="decision" value="rechazar" variant="danger">Rechazar</Button>
              </div>
            </ActionForm>
          )}
          {pendingAny && !decide && pr.requesterId === s.user.id && (s.user.canApprovePurchases || pr.directorId === s.user.id) && (
            <p className="mt-3 text-xs text-slate-500">Usted hizo esta solicitud: debe aprobarla otra persona.</p>
          )}
          {pr.status === "PENDIENTE" && !decide && s.user.canApprovePurchases && pr.approvals.some((a) => a.approverId === s.user.id) && (
            <p className="mt-3 text-xs text-slate-500">Usted ya la aprobó como director de área; la decisión de Gerencia la toma otra persona.</p>
          )}
        </Card>

        {staff && ["PENDIENTE_DIRECTOR", "PENDIENTE", "APROBADA", "COMPRADA"].includes(pr.status) && (
          <Card>
            <h2 className="mb-3 font-semibold">Seguimiento de TI</h2>
            {pr.status === "APROBADA" && (
              <ActionForm action={advancePurchaseAction} className="space-y-2">
                <input type="hidden" name="purchaseId" value={pr.id} />
                <input type="hidden" name="step" value="comprada" />
                <Field label="Nota (opcional)" name="note" maxLength={1000} placeholder="Ej.: factura FE-123, entrega en 3 días" />
                <SubmitButton className="w-full">Marcar como comprada</SubmitButton>
              </ActionForm>
            )}
            {pr.status === "COMPRADA" && (
              <ActionForm action={advancePurchaseAction} className="space-y-2">
                <input type="hidden" name="purchaseId" value={pr.id} />
                <input type="hidden" name="step" value="recibida" />
                <Field label="Nota (opcional)" name="note" maxLength={1000} />
                <SubmitButton className="w-full">Marcar como recibida</SubmitButton>
                {pr.ticket && <p className="text-xs text-slate-500">El ticket vuelve a «En progreso» y su ANS se reanuda.</p>}
              </ActionForm>
            )}
            {pendingAny && <p className="text-sm text-slate-600">Cuando {pr.status === "PENDIENTE_DIRECTOR" ? "el director y Gerencia la aprueben" : "Gerencia la apruebe"} podrá registrar la compra.</p>}
            {(pendingAny || pr.status === "APROBADA") && (
              <details className="mt-4 border-t pt-3">
                <summary className="cursor-pointer text-sm text-red-700">Cancelar solicitud</summary>
                <ActionForm action={advancePurchaseAction} className="mt-2 space-y-2">
                  <input type="hidden" name="purchaseId" value={pr.id} />
                  <input type="hidden" name="step" value="cancelar" />
                  <Field label="Motivo" name="note" required minLength={5} maxLength={1000} />
                  <SubmitButton variant="danger">Cancelar solicitud</SubmitButton>
                </ActionForm>
              </details>
            )}
          </Card>
        )}

        <Card>
          <dl className="space-y-2 text-sm">
            {[
              ["Enviada", pr.submittedAt],
              ["Decidida", pr.decidedAt],
              ["Comprada", pr.purchasedAt],
              ["Recibida", pr.receivedAt],
            ].map(([k, d]) => d ? (
              <div key={k as string} className="flex justify-between gap-2"><dt className="text-slate-500">{k as string}</dt><dd>{fmt.format(d as Date)}</dd></div>
            ) : null)}
          </dl>
        </Card>
      </aside>
    </div>
  );
}
