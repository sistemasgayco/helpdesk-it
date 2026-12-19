import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { listRequesters, requireTicketViewer } from "@/lib/tickets/access";
import { createTicketAction } from "@/lib/tickets/actions";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/tickets/labels";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Nuevo ticket · Helpdesk IT" };

export default async function NewTicketPage() {
  const v = await requireTicketViewer();
  if (!v.company) redirect("/empresa");
  const [categories, requesters] = await Promise.all([
    db.ticketCategory.findMany({ where: { companyId: v.company.id }, orderBy: { name: "asc" } }),
    v.staff ? listRequesters(v.company.id) : Promise.resolve([]),
  ]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Nuevo ticket</h1>
        <p className="text-slate-600">Empresa: {v.company.name}</p>
      </div>
      <Card>
        <ActionForm action={createTicketAction}>
          {v.staff && (
            <Select label="Solicitante" name="requesterId" defaultValue={v.user.id}>
              {requesters.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.documentNumber}</option>)}
            </Select>
          )}
          <Field label="Título" name="title" required minLength={5} maxLength={150} placeholder="Ej.: No enciende el computador de recepción" />
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Descripción</span>
            <textarea
              name="description"
              required
              minLength={10}
              maxLength={10000}
              rows={7}
              placeholder="¿Qué pasa? ¿Desde cuándo? ¿Qué equipo o programa? ¿Algún mensaje de error?"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Prioridad" name="priority" defaultValue="MEDIA">
              {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </Select>
            <Select label="Categoría" name="categoryId" defaultValue="">
              <option value="">Sin categoría</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <SubmitButton>Crear ticket</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
