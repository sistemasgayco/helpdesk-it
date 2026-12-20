import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { findVisibleTicket } from "@/lib/tickets/access";
import { createPurchaseAction } from "@/lib/purchases/actions";
import { ACCEPT, MAX_FILES } from "@/lib/files";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Nueva solicitud de compra · Helpdesk IT" };

const ROWS = 6;
const inputCls = "block w-full rounded-lg border border-slate-300 px-3 py-2 text-base shadow-sm sm:text-sm focus:border-blue-600 focus:outline-none";

export default async function NewPurchasePage(props: PageProps<"/compras/nueva">) {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/panel?sin-permiso=1");
  const sp = await props.searchParams;
  const ticketId = typeof sp.ticket === "string" ? sp.ticket : "";
  const ticket = ticketId ? await findVisibleTicket(s.user, ticketId) : null;
  if (ticketId && !ticket) redirect("/compras/nueva");

  const companies = ticket ? [] : await db.company.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const company = ticket ? ticket.company : (companies.find((c) => c.id === sp.empresa) ?? null);

  if (!company) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-2xl font-bold">Nueva solicitud de compra</h1>
        <Card>
          <form method="get" className="space-y-4">
            <Select label="¿Para qué empresa es la compra?" name="empresa" required defaultValue="">
              <option value="" disabled>Elija la empresa</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Button type="submit">Continuar</Button>
          </form>
          <p className="mt-4 text-sm text-slate-600">Para pedir un repuesto de un ticket, use el botón «Solicitar repuesto» dentro del ticket.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{ticket ? "Solicitar repuesto" : "Nueva solicitud de compra"}</h1>
        <p className="text-slate-600">
          Empresa: {company.name}
          {ticket && <> · Ticket <Link href={`/tickets/${ticket.id}`} className="text-blue-700 hover:underline">#{ticket.number} {ticket.title}</Link></>}
        </p>
      </div>
      <Card>
        <ActionForm action={createPurchaseAction}>
          {ticket ? <input type="hidden" name="ticketId" value={ticket.id} /> : <input type="hidden" name="companyId" value={company.id} />}
          <Field
            label="¿Qué se necesita?"
            name="title"
            required
            minLength={3}
            maxLength={150}
            placeholder={ticket ? "Ej.: Disco SSD 512 GB para portátil de contabilidad" : "Ej.: 3 monitores para el área comercial"}
            defaultValue={ticket?.asset ? `Repuesto para ${ticket.asset.type} ${ticket.asset.assetTag}` : ""}
          />
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Justificación</span>
            <textarea name="justification" required minLength={10} maxLength={5000} rows={3} className={`mt-1 ${inputCls}`}
              placeholder="¿Por qué se necesita? ¿Qué pasa si no se compra?" />
          </label>
          <Field label="Proveedor sugerido (opcional)" name="supplier" maxLength={150} />

          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Ítems (valores en pesos, antes de impuestos o con IVA según la cotización)</legend>
            <div className="mt-2 space-y-3">
              <div className="hidden gap-2 text-xs uppercase text-slate-500 sm:grid sm:grid-cols-[1fr_6rem_10rem]">
                <span>Descripción</span><span>Cantidad</span><span>Valor unitario</span>
              </div>
              {Array.from({ length: ROWS }, (_, i) => (
                <div key={i} className="grid grid-cols-2 gap-2 border-b border-slate-100 pb-3 sm:grid-cols-[1fr_6rem_10rem] sm:border-0 sm:pb-0">
                  <input name={`desc_${i}`} aria-label={`Descripción ítem ${i + 1}`} placeholder={`Ítem ${i + 1}`} maxLength={300} required={i === 0} className={`col-span-2 sm:col-span-1 ${inputCls}`} />
                  <input name={`qty_${i}`} aria-label={`Cantidad ítem ${i + 1}`} type="number" min={1} max={10000} placeholder="Cant." defaultValue={i === 0 ? 1 : undefined} className={inputCls} />
                  <input name={`price_${i}`} aria-label={`Valor unitario ítem ${i + 1}`} type="number" min={0} step="0.01" placeholder="$ unitario" required={i === 0} className={inputCls} />
                </div>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="text-sm font-medium text-slate-700">Cotizaciones</span>
            <input type="file" name="quotes" multiple required accept={ACCEPT}
              className="mt-1 block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-4 file:py-2 file:text-blue-700" />
            <span className="mt-1 block text-xs text-slate-500">PDF, imagen, Excel o Word. Hasta {MAX_FILES} archivos de 10 MB. Puede adjuntar varias para que Gerencia elija.</span>
          </label>

          {ticket && (
            <p className="rounded-lg bg-fuchsia-50 px-3 py-2 text-sm text-fuchsia-900">
              El ticket pasará a «En espera de repuesto» y su ANS queda en pausa hasta que llegue el repuesto o Gerencia rechace la compra.
            </p>
          )}
          <SubmitButton>Enviar a aprobación de Gerencia</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
