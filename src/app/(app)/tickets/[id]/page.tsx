import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { findVisibleTicket, listStaff, requireTicketViewer } from "@/lib/tickets/access";
import { addCommentAction, requesterDecisionAction, takeTicketAction, updateTicketAction } from "@/lib/tickets/actions";
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, parsePriority, parseStatus } from "@/lib/tickets/labels";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Card, Select } from "@/components/ui";
import { PriorityBadge, StatusBadge } from "../badges";

export const metadata = { title: "Ticket · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });

function eventText(type: string, from: string | null, to: string | null): string {
  const label = (v: string | null) => (v ? STATUS_LABEL[parseStatus(v)!] ?? PRIORITY_LABEL[parsePriority(v)!] ?? v : "—");
  switch (type) {
    case "CREADO": return "creó el ticket";
    case "ESTADO": return `cambió el estado de «${label(from)}» a «${label(to)}»`;
    case "PRIORIDAD": return `cambió la prioridad de «${label(from)}» a «${label(to)}»`;
    case "ASIGNACION": return to ? `asignó el ticket a ${to}` : "dejó el ticket sin asignar";
    case "CATEGORIA": return to ? `cambió la categoría a «${to}»` : "quitó la categoría";
    default: return type;
  }
}

const textareaCls =
  "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-base shadow-sm sm:text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20";

export default async function TicketPage(props: PageProps<"/tickets/[id]">) {
  const v = await requireTicketViewer();
  const { id } = await props.params;
  const ticket = await findVisibleTicket(v.user, id);
  if (!ticket) notFound();

  const [comments, events, staffList, categories] = await Promise.all([
    db.ticketComment.findMany({
      // Las notas internas nunca salen del servidor hacia un usuario final.
      where: { ticketId: ticket.id, ...(v.staff ? {} : { internal: false }) },
      orderBy: { createdAt: "asc" },
      include: { author: { select: { name: true, role: true } } },
    }),
    db.ticketEvent.findMany({ where: { ticketId: ticket.id }, orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } } }),
    v.staff ? listStaff() : Promise.resolve([]),
    v.staff ? db.ticketCategory.findMany({ where: { companyId: ticket.companyId }, orderBy: { name: "asc" } }) : Promise.resolve([]),
  ]);

  const timeline = [
    ...comments.map((c) => ({ kind: "comment" as const, at: c.createdAt, c })),
    ...events.map((e) => ({ kind: "event" as const, at: e.createdAt, e })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  const isRequester = ticket.requesterId === v.user.id;
  const closed = ticket.status === "CERRADO";

  return (
    <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
      <div className="space-y-6 lg:col-span-2">
        <div>
          <Link href="/tickets" className="text-sm text-blue-700 hover:underline">← Tickets</Link>
          <h1 className="mt-2 text-2xl font-bold">
            <span className="text-slate-400">#{ticket.number}</span> {ticket.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
            <span>· {ticket.company.name}</span>
            <span>· Creado {fmt.format(ticket.createdAt)}</span>
          </div>
        </div>

        <Card>
          <p className="text-xs font-medium uppercase text-slate-500">Descripción</p>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm">{ticket.description}</p>
        </Card>

        {isRequester && ticket.status === "RESUELTO" && (
          <Card className="border-green-300 bg-green-50">
            <h2 className="font-semibold text-green-900">El equipo de TI marcó este ticket como resuelto</h2>
            <p className="mt-1 text-sm text-green-900">¿Quedó solucionado?</p>
            <ActionForm action={requesterDecisionAction} className="mt-3 space-y-3">
              <input type="hidden" name="ticketId" value={ticket.id} />
              <textarea name="reason" rows={2} maxLength={5000} placeholder="Comentario (obligatorio si lo reabre)" className={textareaCls} />
              <div className="flex gap-2">
                <Button type="submit" name="decision" value="cerrar">Sí, cerrar ticket</Button>
                <Button type="submit" name="decision" value="reabrir" variant="secondary">No, sigue el problema</Button>
              </div>
            </ActionForm>
          </Card>
        )}

        <div className="space-y-3">
          <h2 className="font-semibold">Seguimiento</h2>
          {timeline.map((item) =>
            item.kind === "event" ? (
              <p key={item.e.id} className="pl-3 text-xs text-slate-500">
                {fmt.format(item.at)} · <strong>{item.e.actor.name}</strong> {eventText(item.e.type, item.e.fromValue, item.e.toValue)}
              </p>
            ) : (
              <div
                key={item.c.id}
                className={`rounded-xl border p-4 ${item.c.internal ? "border-amber-300 bg-amber-50" : item.c.author.role === "USUARIO" ? "border-slate-200 bg-white" : "border-blue-200 bg-blue-50"}`}
              >
                <p className="text-xs text-slate-600">
                  <strong>{item.c.author.name}</strong>
                  {item.c.author.role !== "USUARIO" && " · TI"}
                  {item.c.internal && <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 font-medium text-amber-900">Nota interna</span>}
                  <span className="ml-2">{fmt.format(item.at)}</span>
                </p>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm">{item.c.body}</p>
              </div>
            ),
          )}
        </div>

        {closed ? (
          <p className="text-sm text-slate-600">Este ticket está cerrado. Si el problema vuelve, cree un ticket nuevo.</p>
        ) : (
          <Card>
            <ActionForm action={addCommentAction} className="space-y-3">
              <input type="hidden" name="ticketId" value={ticket.id} />
              <label className="block">
                <span className="text-sm font-medium text-slate-700">Agregar comentario</span>
                <textarea name="body" required rows={4} maxLength={10000} className={textareaCls} />
              </label>
              {v.staff && (
                <label className="flex items-center gap-2 text-sm text-amber-900">
                  <input type="checkbox" name="internal" className="size-4" /> Nota interna (el usuario no la ve)
                </label>
              )}
              <SubmitButton>Enviar</SubmitButton>
            </ActionForm>
          </Card>
        )}
      </div>

      <aside className="space-y-6">
        <Card>
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs uppercase text-slate-500">Solicitante</dt><dd>{ticket.requester.name}</dd>
              {v.staff && <dd className="text-xs text-slate-500">Doc. {ticket.requester.documentNumber} · {ticket.requester.email}</dd>}</div>
            <div><dt className="text-xs uppercase text-slate-500">Asignado a</dt><dd>{ticket.assignee?.name ?? "Sin asignar"}</dd></div>
            <div><dt className="text-xs uppercase text-slate-500">Categoría</dt><dd>{ticket.category?.name ?? "Sin categoría"}</dd></div>
            {ticket.resolvedAt && <div><dt className="text-xs uppercase text-slate-500">Resuelto</dt><dd>{fmt.format(ticket.resolvedAt)}</dd></div>}
          </dl>
        </Card>

        {v.staff && (
          <Card>
            <h2 className="mb-3 font-semibold">Gestionar</h2>
            {ticket.assigneeId !== v.user.id && !closed && (
              <form action={takeTicketAction} className="mb-4">
                <input type="hidden" name="ticketId" value={ticket.id} />
                <Button type="submit" className="w-full">Tomar este ticket</Button>
              </form>
            )}
            <ActionForm action={updateTicketAction} className="space-y-3">
              <input type="hidden" name="ticketId" value={ticket.id} />
              <Select label="Estado" name="status" defaultValue={ticket.status}>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </Select>
              <Select label="Prioridad" name="priority" defaultValue={ticket.priority}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </Select>
              <Select label="Asignado a" name="assigneeId" defaultValue={ticket.assigneeId ?? ""}>
                <option value="">Sin asignar</option>
                {staffList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              <Select label="Categoría" name="categoryId" defaultValue={ticket.categoryId ?? ""}>
                <option value="">Sin categoría</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <SubmitButton className="w-full" variant="secondary">Guardar cambios</SubmitButton>
            </ActionForm>
          </Card>
        )}
      </aside>
    </div>
  );
}
