import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { findVisibleTicket, listCategoryTree, listStaff, listTicketAssets, requireTicketViewer } from "@/lib/tickets/access";
import { AssetSelect } from "../asset-select";
import { PurchaseStatusBadge } from "../../compras/badges";
import { money } from "@/lib/purchases/labels";
import { getBusinessHours, slaView } from "@/lib/sla/sla";
import { formatMinutes } from "@/lib/sla/calendar";
import { categoryLink } from "@/lib/tickets/category-link";
import { CategorySelect } from "../category-select";
import { addCommentAction, addWatcherAction, removeWatcherAction, requesterDecisionAction, setTicketSlaAction, takeTicketAction, updateTicketAction } from "@/lib/tickets/actions";
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, parsePriority, parseStatus } from "@/lib/tickets/labels";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Card, Field, Select } from "@/components/ui";
import { PriorityBadge, SlaBadge, StatusBadge } from "../badges";

export const metadata = { title: "Ticket · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });

function eventText(type: string, from: string | null, to: string | null): string {
  const label = (v: string | null) => (v ? STATUS_LABEL[parseStatus(v)!] ?? PRIORITY_LABEL[parsePriority(v)!] ?? v : "—");
  switch (type) {
    case "CREADO": return "creó el ticket";
    case "ESTADO": return `cambió el estado de «${label(from)}» a «${label(to)}»`;
    case "PRIORIDAD": return `cambió la prioridad de «${label(from)}» a «${label(to)}»`;
    case "ASIGNACION":
      if (from === "AUTO") return `asignó automáticamente a ${to} (técnico del grupo con menos carga)`;
      return to ? `asignó el ticket a ${to}` : "dejó el ticket sin asignar";
    case "GRUPO": return to ? `envió el ticket al grupo «${to}»` : "dejó el ticket sin grupo";
    case "ELEMENTO": return to ? `cambió el elemento a «${to}»` : "quitó el elemento";
    case "COMPRA": return to ?? "actualizó una compra";
    case "CATEGORIA": return to ? `cambió la categoría a «${to}»` : "quitó la categoría";
    case "ANS": return from ? `ajustó el tiempo estimado de ${from} a ${to} hábiles` : `definió un tiempo estimado de ${to} hábiles`;
    case "OBSERVADOR": return to ? `agregó a ${to} como observador` : `quitó a ${from} de los observadores`;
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

  const canManageWatchers = v.staff || ticket.requesterId === v.user.id;
  const [comments, events, staffList, categories, watchers, hours, assets, purchases] = await Promise.all([
    db.ticketComment.findMany({
      // Las notas internas nunca salen del servidor hacia un usuario final.
      where: { ticketId: ticket.id, ...(v.staff ? {} : { internal: false }) },
      orderBy: { createdAt: "asc" },
      include: { author: { select: { name: true, role: true } } },
    }),
    db.ticketEvent.findMany({ where: { ticketId: ticket.id }, orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } } }),
    v.staff ? listStaff() : Promise.resolve([]),
    v.staff ? listCategoryTree() : Promise.resolve([]),
    db.ticketWatcher.findMany({ where: { ticketId: ticket.id }, include: { user: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } }),
    getBusinessHours(),
    v.staff ? listTicketAssets(ticket.companyId) : Promise.resolve([]),
    db.purchaseRequest.findMany({
      where: { ticketId: ticket.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, number: true, title: true, status: true, total: true },
    }),
  ]);
  const sla = slaView(ticket, hours);
  // Personas que se pueden agregar como observadores: TI y usuarios de la empresa del ticket.
  const watcherCandidates = canManageWatchers
    ? await db.user.findMany({
        where: {
          active: true,
          id: { notIn: [ticket.requesterId, ...watchers.map((w) => w.userId)] },
          OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId: ticket.companyId } } }],
        },
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      })
    : [];
  const categoryName = ticket.category ? (ticket.category.parent ? `${ticket.category.parent.name} › ${ticket.category.name}` : ticket.category.name) : null;

  const link = categoryLink(ticket.category, ticket.category?.parent);

  const timeline = [
    ...comments.map((c) => ({ kind: "comment" as const, at: c.createdAt, c })),
    ...events.map((e) => ({ kind: "event" as const, at: e.createdAt, e })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  const isRequester = ticket.requesterId === v.user.id;
  const closed = ticket.status === "CERRADO";
  const canSetSla = v.staff && ticket.slaManual && !closed && ticket.status !== "RESUELTO";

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
                {fmt.format(item.at)} · <strong>{item.e.type === "GRUPO" || (item.e.type === "ASIGNACION" && item.e.fromValue === "AUTO") ? "El sistema" : item.e.actor.name}</strong> {eventText(item.e.type, item.e.fromValue, item.e.toValue)}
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
              {v.staff && <dd className="text-xs text-slate-500">Doc. {ticket.requester.documentNumber} · {ticket.requester.deletedAt ? "usuario eliminado" : ticket.requester.email}</dd>}</div>
            <div><dt className="text-xs uppercase text-slate-500">Asignado a</dt><dd>{ticket.assignee?.name ?? "Sin asignar"}</dd></div>
            <div><dt className="text-xs uppercase text-slate-500">Categoría</dt><dd>{categoryName ?? "Sin categoría"}</dd>
              {link && <dd className="mt-1 break-words">{ticket.requesterId === v.user.id ? "Debe llenar: " : "El solicitante debe llenar: "}<a href={link.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{link.label} ↗</a></dd>}</div>
            {ticket.group && <div><dt className="text-xs uppercase text-slate-500">Grupo</dt><dd>{ticket.group.name}</dd></div>}
            <div>
              <dt className="text-xs uppercase text-slate-500">Elemento</dt>
              {ticket.asset ? (
                <dd>
                  {v.staff ? <Link href={`/inventario/${ticket.asset.id}`} className="text-blue-700 hover:underline">{ticket.asset.assetTag}</Link> : ticket.asset.assetTag}
                  {" · "}{ticket.asset.type} {[ticket.asset.brand, ticket.asset.model].filter(Boolean).join(" ")}
                  {ticket.asset.serialNumber && <span className="block text-xs text-slate-500">Serial {ticket.asset.serialNumber}</span>}
                </dd>
              ) : <dd className="text-slate-500">No aplica</dd>}
            </div>
            {ticket.resolvedAt && <div><dt className="text-xs uppercase text-slate-500">Resuelto</dt><dd>{fmt.format(ticket.resolvedAt)}</dd></div>}
          </dl>
        </Card>

        <Card>
          <h2 className="font-semibold">Tiempo de solución (ANS)</h2>
          {sla.kind === "pending" ? (
            <div className="mt-3 space-y-2 text-sm">
              <SlaBadge sla={sla} />
              <p className="text-slate-600">{v.staff ? "El tiempo de esta categoría depende de la solicitud. Revísela y defina el estimado." : "El tiempo depende de su solicitud. TI la revisará y le avisará el estimado."}</p>
            </div>
          ) : sla.kind === "none" ? (
            <p className="mt-2 text-sm text-slate-600">{ticket.slaManual ? "Se resolvió sin definir un tiempo estimado." : "Este ticket no tiene ANS: asígnele una categoría con tiempo definido."}</p>
          ) : (
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2"><dt className="text-slate-500">Estado</dt><dd><SlaBadge sla={sla} /></dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Meta</dt><dd>{formatMinutes(ticket.slaMinutes ?? 0)} hábiles</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Consumido</dt><dd>{formatMinutes(sla.kind === "running" ? (ticket.slaMinutes ?? 0) - (sla.overdue ? -sla.remaining : sla.remaining) : sla.elapsed)}</dd></div>
              {sla.kind === "running" && <div className="flex justify-between gap-2"><dt className="text-slate-500">Vence</dt><dd>{fmt.format(sla.dueAt)}</dd></div>}
              {ticket.firstResponseAt && <div className="flex justify-between gap-2"><dt className="text-slate-500">Primera respuesta</dt><dd>{fmt.format(ticket.firstResponseAt)}</dd></div>}
            </dl>
          )}
          {canSetSla && (
            <ActionForm action={setTicketSlaAction} className="mt-4 space-y-3 border-t border-slate-200 pt-4">
              <input type="hidden" name="ticketId" value={ticket.id} />
              <Field label="Tiempo estimado (horas hábiles)" name="hours" type="number" min={1} max={2000} step={1} required defaultValue={ticket.slaMinutes ? ticket.slaMinutes / 60 : ""} />
              <SubmitButton className="w-full" variant={ticket.slaMinutes ? "secondary" : "primary"}>{ticket.slaMinutes ? "Ajustar tiempo" : "Definir tiempo"}</SubmitButton>
            </ActionForm>
          )}
          <p className="mt-3 text-xs text-slate-500">{ticket.slaManual && "Cuenta desde que TI define el tiempo estimado. "}Se cuenta en horario hábil y se pausa mientras el ticket espera respuesta del usuario o un repuesto.</p>
        </Card>

        <Card>
          <h2 className="font-semibold">Observadores</h2>
          {watchers.length === 0 && <p className="mt-2 text-sm text-slate-500">Nadie más sigue este ticket.</p>}
          <ul className="mt-2 space-y-1 text-sm">
            {watchers.map((w) => (
              <li key={w.userId}>
                <ActionForm action={removeWatcherAction} className="flex items-center justify-between gap-2">
                  <input type="hidden" name="ticketId" value={ticket.id} />
                  <input type="hidden" name="userId" value={w.userId} />
                  <span>{w.user.name}</span>
                  {(canManageWatchers || w.userId === v.user.id) && (
                    <button type="submit" className="text-xs text-red-700 hover:underline">{w.userId === v.user.id ? "dejar de seguir" : "quitar"}</button>
                  )}
                </ActionForm>
              </li>
            ))}
          </ul>
          {canManageWatchers && !closed && watcherCandidates.length > 0 && (
            <ActionForm action={addWatcherAction} className="mt-3 flex gap-2">
              <input type="hidden" name="ticketId" value={ticket.id} />
              <div className="min-w-0 flex-1">
                <Select name="userId" aria-label="Agregar observador" required defaultValue="">
                  <option value="" disabled>Agregar observador…</option>
                  {watcherCandidates.map((u) => <option key={u.id} value={u.id}>{u.name}{u.role !== "USUARIO" ? " (TI)" : ""}</option>)}
                </Select>
              </div>
              <SubmitButton variant="secondary">Agregar</SubmitButton>
            </ActionForm>
          )}
          <p className="mt-3 text-xs text-slate-500">Los observadores pueden ver el ticket y comentar.</p>
        </Card>

        {(v.staff || purchases.length > 0) && (
          <Card>
            <h2 className="font-semibold">Repuestos y compras</h2>
            {purchases.length === 0 && <p className="mt-2 text-sm text-slate-500">No se han pedido repuestos.</p>}
            <ul className="mt-2 space-y-2 text-sm">
              {purchases.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                  {v.staff ? <Link href={`/compras/${p.id}`} className="text-blue-700 hover:underline">OC-{p.number} {p.title}</Link> : <span>OC-{p.number} {p.title}</span>}
                  <span className="flex items-center gap-2">
                    {v.staff && <span className="text-xs text-slate-500">{money.format(Number(p.total))}</span>}
                    <PurchaseStatusBadge status={p.status} />
                  </span>
                </li>
              ))}
            </ul>
            {v.staff && !closed && ticket.status !== "RESUELTO" && (
              <Link href={`/compras/nueva?ticket=${ticket.id}`} className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">
                Solicitar repuesto
              </Link>
            )}
            {v.staff && <p className="mt-2 text-xs text-slate-500">Se adjunta la cotización y Gerencia la aprueba. Mientras tanto el ANS queda en pausa.</p>}
          </Card>
        )}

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
              <CategorySelect tree={categories} defaultValue={ticket.categoryId ?? ""} />
              <AssetSelect assets={assets} grouped defaultValue={ticket.assetId ?? ""} />
              <SubmitButton className="w-full" variant="secondary">Guardar cambios</SubmitButton>
            </ActionForm>
          </Card>
        )}
      </aside>
    </div>
  );
}
