"use server";
// Server Actions de tickets. Cada una vuelve a comprobar quién es el usuario y
// si puede ver/cambiar el ticket: nunca confía en lo que mande el formulario.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/auth/actions";
import type { TicketStatus } from "@/generated/prisma/client";
import { findVisibleTicket, requireTicketViewer } from "./access";
import { recomputeTicketSla, slaForCategory } from "@/lib/sla/sla";
import { formatMinutes } from "@/lib/sla/calendar";
import { autoRouteTicket } from "./assign";
import { assetLabel } from "@/lib/inventory/labels";

/** ¿La categoría (o su categoría padre) exige escoger el elemento afectado? */
async function categoryRequiresAsset(categoryId: string | null) {
  if (!categoryId) return false;
  const c = await db.ticketCategory.findUnique({ where: { id: categoryId }, select: { requiresAsset: true, parent: { select: { requiresAsset: true } } } });
  return !!(c?.requiresAsset || c?.parent?.requiresAsset);
}

/**
 * Elemento válido para un ticket. El usuario final solo puede escoger los
 * elementos que tiene asignados; TI puede escoger cualquiera de la empresa.
 */
async function validAsset(assetId: string, companyId: string, requesterId: string, staff: boolean) {
  return db.asset.findFirst({
    where: { id: assetId, companyId, status: { not: "DADO_DE_BAJA" }, ...(staff ? {} : { assignedToId: requesterId }) },
    select: { id: true, assetTag: true, type: true, brand: true, model: true },
  });
}

/** Categoría activa válida (categoría o subcategoría). */
async function validCategory(categoryId: string | null) {
  if (!categoryId) return true;
  return !!(await db.ticketCategory.findFirst({ where: { id: categoryId, active: true, OR: [{ parentId: null }, { parent: { active: true } }] } }));
}

/** Nombre legible "Categoría › Subcategoría". */
async function categoryLabel(categoryId: string | null) {
  if (!categoryId) return null;
  const c = await db.ticketCategory.findUnique({ where: { id: categoryId }, select: { name: true, parent: { select: { name: true } } } });
  return c ? (c.parent ? `${c.parent.name} › ${c.name}` : c.name) : null;
}
import { STATUS_LABEL, parsePriority, parseStatus } from "./labels";
import { notify, staffIds, ticketAudience } from "@/lib/notify/notify";

/** Avisa a quienes siguen el ticket (solicitante, responsable, observadores), menos a quien hizo el cambio. */
async function tellTicket(ticketId: string, actorId: string, title: (t: { number: number; title: string }) => string, body: string | null, opts: { staffOnly?: boolean; extra?: (string | null)[] } = {}) {
  const t = await db.ticket.findUnique({ where: { id: ticketId }, select: { number: true, title: true, company: { select: { name: true } } } });
  if (!t) return;
  const to = [...(await ticketAudience(ticketId, { staffOnly: opts.staffOnly })), ...(opts.extra ?? [])];
  await notify(to, { title: title(t), body: [`«${t.title}» · ${t.company.name}`, body].filter(Boolean).join("\n"), link: `/tickets/${ticketId}` }, actorId);
}

function str(fd: FormData, name: string, max = 200): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** Fechas que acompañan a cada estado. */
function statusDates(status: TicketStatus) {
  return {
    resolvedAt: status === "RESUELTO" || status === "CERRADO" ? new Date() : null,
    closedAt: status === "CERRADO" ? new Date() : null,
  };
}

// --- Crear ------------------------------------------------------------------------

export async function createTicketAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const v = await requireTicketViewer();
  // Usuario final: siempre su empresa activa. TI: la empresa elegida en el formulario.
  let companyId: string;
  if (v.staff) {
    const chosen = str(fd, "companyId", 40);
    if (!(await db.company.findFirst({ where: { id: chosen, active: true }, select: { id: true } }))) {
      return { error: "Elija una empresa activa." };
    }
    companyId = chosen;
  } else {
    if (!v.company) return { error: "Elija primero la empresa." };
    companyId = v.company.id;
  }

  const title = str(fd, "title", 150);
  const description = str(fd, "description", 10000);
  const priority = parsePriority(str(fd, "priority", 20)) ?? "MEDIA";
  const categoryId = str(fd, "categoryId", 40) || null;
  if (title.length < 5) return { error: "Escriba un título de al menos 5 caracteres." };
  if (description.length < 10) return { error: "Describa el problema (mínimo 10 caracteres)." };

  if (!categoryId && (await db.ticketCategory.count({ where: { active: true } })) > 0) return { error: "Elija la categoría del ticket." };
  if (!(await validCategory(categoryId))) return { error: "Categoría no válida." };
  const sla = await slaForCategory(categoryId);

  // El personal de TI puede registrar el ticket a nombre de otra persona.
  let requesterId = v.user.id;
  const requested = str(fd, "requesterId", 40);
  if (v.staff && requested && requested !== v.user.id) {
    const ok = await db.user.findFirst({
      where: {
        id: requested,
        active: true,
        OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId } } }],
      },
      select: { id: true },
    });
    if (!ok) return { error: "El solicitante no pertenece a esta empresa." };
    requesterId = requested;
  }

  const assetId = str(fd, "assetId", 40) || null;
  if (assetId && !(await validAsset(assetId, companyId, requesterId, v.staff))) return { error: "Elemento no válido: escoja uno de los elementos asignados." };
  if (!assetId && (await categoryRequiresAsset(categoryId))) {
    return { error: "Para esta categoría debe escoger el elemento afectado. Si no aparece, pida a TI que lo registre a su nombre." };
  }

  const ticket = await db.$transaction(async (tx) => {
    // Consecutivo atómico por empresa.
    const { ticketSeq } = await tx.company.update({
      where: { id: companyId },
      data: { ticketSeq: { increment: 1 } },
      select: { ticketSeq: true },
    });
    const t = await tx.ticket.create({
      data: { number: ticketSeq, companyId, title, description, priority, categoryId, requesterId, slaMinutes: sla.minutes, slaManual: sla.manual, assetId },
    });
    await tx.ticketEvent.create({ data: { ticketId: t.id, actorId: v.user.id, type: "CREADO", toValue: priority } });
    return t;
  });

  // Grupo de la categoría y técnico con menos carga.
  await autoRouteTicket(ticket.id, v.user.id);
  await recomputeTicketSla(ticket.id);
  const routed = await db.ticket.findUnique({ where: { id: ticket.id }, select: { assigneeId: true } });
  // Sin responsable: avisa a todo el personal de TI para que alguien lo tome.
  if (!routed?.assigneeId) await notify(await staffIds(), { title: `Nuevo ticket sin asignar #${ticket.number}`, body: `«${title}» · ${v.user.name}`, link: `/tickets/${ticket.id}` }, v.user.id);
  if (requesterId !== v.user.id) await notify([requesterId], { title: `TI registró el ticket #${ticket.number} a su nombre`, body: `«${title}»`, link: `/tickets/${ticket.id}` }, v.user.id);
  redirect(`/tickets/${ticket.id}`);
}

// --- Comentarios --------------------------------------------------------------------

export async function addCommentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const ticket = await findVisibleTicket(s.user, str(fd, "ticketId", 40));
  if (!ticket) return { error: "Ticket no encontrado." };
  if (ticket.status === "CERRADO") return { error: "El ticket está cerrado. Cree uno nuevo si el problema continúa." };

  const body = str(fd, "body", 10000);
  if (body.length < 2) return { error: "Escriba el comentario." };
  const staff = isStaff(s.user.role);
  const internal = staff && fd.get("internal") === "on";

  await db.$transaction(async (tx) => {
    await tx.ticketComment.create({ data: { ticketId: ticket.id, authorId: s.user.id, body, internal } });
    // Primera respuesta de TI al solicitante (para los indicadores).
    if (staff && !internal && !ticket.firstResponseAt && ticket.requesterId !== s.user.id) {
      await tx.ticket.update({ where: { id: ticket.id }, data: { firstResponseAt: new Date() } });
    }
    // Si el ticket esperaba respuesta del usuario y este responde, vuelve a "en progreso".
    if (!staff && ticket.status === "EN_ESPERA") {
      await tx.ticket.update({ where: { id: ticket.id }, data: { status: "EN_PROGRESO" } });
      await tx.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "ESTADO", fromValue: "EN_ESPERA", toValue: "EN_PROGRESO" } });
    }
  });
  if (!staff && ticket.status === "EN_ESPERA") await recomputeTicketSla(ticket.id);
  await tellTicket(ticket.id, s.user.id, (t) => `${internal ? "Nota interna" : "Nuevo comentario"} en el ticket #${t.number}`, `${s.user.name}: ${body.length > 300 ? body.slice(0, 300) + "…" : body}`, { staffOnly: internal });
  revalidatePath(`/tickets/${ticket.id}`);
  return { ok: internal ? "Nota interna agregada." : "Comentario agregado." };
}

// --- Gestión (solo personal de TI) ---------------------------------------------------

export async function updateTicketAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  if (!isStaff(s.user.role)) return { error: "No tiene permiso para gestionar tickets." };
  const ticket = await findVisibleTicket(s.user, str(fd, "ticketId", 40));
  if (!ticket) return { error: "Ticket no encontrado." };

  const status = parseStatus(str(fd, "status", 20));
  const priority = parsePriority(str(fd, "priority", 20));
  const assigneeId = str(fd, "assigneeId", 40) || null;
  const categoryId = str(fd, "categoryId", 40) || null;
  const assetId = fd.has("assetId") ? str(fd, "assetId", 40) || null : ticket.assetId;
  if (!status || !priority) return { error: "Estado o prioridad no válidos." };
  const asset = assetId && assetId !== ticket.assetId ? await validAsset(assetId, ticket.companyId, ticket.requesterId, true) : null;
  if (assetId && assetId !== ticket.assetId && !asset) return { error: "Elemento no válido." };

  if (assigneeId && !(await db.user.findFirst({ where: { id: assigneeId, active: true, role: { in: ["TECNICO", "ADMINISTRADOR"] } } }))) {
    return { error: "Solo se puede asignar a personal de TI activo." };
  }
  if (categoryId !== ticket.categoryId && !(await validCategory(categoryId))) return { error: "Categoría no válida." };

  const events: { type: "ESTADO" | "PRIORIDAD" | "ASIGNACION" | "CATEGORIA" | "ELEMENTO"; fromValue: string | null; toValue: string | null }[] = [];
  if (status !== ticket.status) events.push({ type: "ESTADO", fromValue: ticket.status, toValue: status });
  if (priority !== ticket.priority) events.push({ type: "PRIORIDAD", fromValue: ticket.priority, toValue: priority });
  if (assigneeId !== ticket.assigneeId) events.push({ type: "ASIGNACION", fromValue: ticket.assignee?.name ?? null, toValue: assigneeId });
  if (categoryId !== ticket.categoryId) events.push({ type: "CATEGORIA", fromValue: await categoryLabel(ticket.categoryId), toValue: categoryId });
  if (assetId !== ticket.assetId) events.push({ type: "ELEMENTO", fromValue: ticket.asset ? assetLabel(ticket.asset) : null, toValue: asset ? assetLabel(asset) : null });
  if (events.length === 0) return { ok: "No hubo cambios." };

  // Guardar nombres legibles en el historial.
  const names = new Map<string, string>();
  if (assigneeId) names.set(assigneeId, (await db.user.findUnique({ where: { id: assigneeId }, select: { name: true } }))?.name ?? "");
  if (categoryId) names.set(categoryId, (await categoryLabel(categoryId)) ?? "");

  // Al cambiar la categoría cambia la meta de ANS. Entre categorías de ANS
  // manual se conserva el tiempo estimado que ya se definió para la solicitud.
  const newSla = categoryId !== ticket.categoryId ? await slaForCategory(categoryId) : null;
  const slaChange = newSla && !(newSla.manual && ticket.slaManual) ? { slaMinutes: newSla.minutes, slaManual: newSla.manual, slaStartAt: null } : {};

  await db.$transaction([
    db.ticket.update({
      where: { id: ticket.id },
      data: {
        status,
        priority,
        assigneeId,
        categoryId,
        assetId,
        ...slaChange,
        ...(status !== ticket.status ? statusDates(status) : {}),
        ...(status !== ticket.status && !ticket.firstResponseAt ? { firstResponseAt: new Date() } : {}),
      },
    }),
    db.ticketEvent.createMany({
      data: events.map((e) => ({
        ticketId: ticket.id,
        actorId: s.user.id,
        type: e.type,
        fromValue: e.fromValue,
        toValue: e.type === "ASIGNACION" || e.type === "CATEGORIA" ? (e.toValue ? names.get(e.toValue) ?? null : null) : e.toValue,
      })),
    }),
  ]);
  // Si cambió la categoría, el ticket pasa al grupo que la atiende. Si el
  // técnico eligió a mano un responsable, se respeta.
  if (categoryId !== ticket.categoryId) await autoRouteTicket(ticket.id, s.user.id, { keepAssignee: assigneeId !== ticket.assigneeId });
  await recomputeTicketSla(ticket.id);
  if (assigneeId && assigneeId !== ticket.assigneeId) {
    await notify([assigneeId], { title: `Se le asignó el ticket #${ticket.number}`, body: `«${ticket.title}» · ${ticket.company.name}\nAsignado por ${s.user.name}.`, link: `/tickets/${ticket.id}` }, s.user.id);
  }
  if (status !== ticket.status) {
    await tellTicket(ticket.id, s.user.id, (t) => `Ticket #${t.number}: ${STATUS_LABEL[status]}`, status === "RESUELTO" ? "TI marcó el ticket como resuelto. Confirme la solución o reábralo si el problema sigue." : status === "EN_ESPERA" ? "TI espera su respuesta para continuar." : `Cambio hecho por ${s.user.name}.`);
  }
  revalidatePath(`/tickets/${ticket.id}`);
  return { ok: "Ticket actualizado." };
}

/** ANS manual: TI define o ajusta el tiempo estimado según la solicitud. */
export async function setTicketSlaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  if (!isStaff(s.user.role)) return { error: "No tiene permiso para definir el ANS." };
  const ticket = await findVisibleTicket(s.user, str(fd, "ticketId", 40));
  if (!ticket) return { error: "Ticket no encontrado." };
  if (!ticket.slaManual) return { error: "El ANS de este ticket es automático: lo define su categoría." };
  if (ticket.status === "RESUELTO" || ticket.status === "CERRADO") return { error: "El ticket ya está resuelto: no se puede cambiar el tiempo estimado." };
  const hours = Number(str(fd, "hours", 6));
  if (!Number.isInteger(hours) || hours < 1 || hours > 2000) return { error: "Escriba el tiempo estimado en horas hábiles enteras (1 a 2000)." };
  const slaMinutes = hours * 60;
  if (slaMinutes === ticket.slaMinutes) return { ok: "No hubo cambios." };

  const now = new Date();
  await db.$transaction([
    db.ticket.update({
      where: { id: ticket.id },
      // Al ajustarlo se conserva el inicio: el tiempo ya consumido sigue contando.
      data: { slaMinutes, slaStartAt: ticket.slaStartAt ?? now, firstResponseAt: ticket.firstResponseAt ?? now },
    }),
    db.ticketEvent.create({
      data: { ticketId: ticket.id, actorId: s.user.id, type: "ANS", fromValue: ticket.slaMinutes ? formatMinutes(ticket.slaMinutes) : null, toValue: formatMinutes(slaMinutes) },
    }),
  ]);
  await recomputeTicketSla(ticket.id);
  await tellTicket(ticket.id, s.user.id, (t) => `Ticket #${t.number}: tiempo estimado de ${hours} h hábiles`, `${ticket.slaMinutes ? "Tiempo ajustado" : "Definido"} por ${s.user.name}.`);
  revalidatePath(`/tickets/${ticket.id}`);
  return { ok: "Tiempo estimado guardado." };
}

export async function takeTicketAction(fd: FormData) {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/tickets");
  const ticket = await findVisibleTicket(s.user, str(fd, "ticketId", 40));
  if (!ticket) redirect("/tickets");
  if (ticket.assigneeId !== s.user.id && ticket.status !== "CERRADO") {
    const newStatus = ticket.status === "ABIERTO" ? "EN_PROGRESO" : ticket.status;
    await db.$transaction([
      db.ticket.update({ where: { id: ticket.id }, data: { assigneeId: s.user.id, status: newStatus, firstResponseAt: ticket.firstResponseAt ?? new Date() } }),
      db.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "ASIGNACION", fromValue: ticket.assignee?.name ?? null, toValue: s.user.name } }),
      ...(newStatus !== ticket.status
        ? [db.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "ESTADO", fromValue: ticket.status, toValue: newStatus } })]
        : []),
    ]);
    await recomputeTicketSla(ticket.id);
    await tellTicket(ticket.id, s.user.id, (t) => `${s.user.name} tomó el ticket #${t.number}`, null);
  }
  redirect(`/tickets/${ticket.id}`);
}

// --- Solicitante: confirmar solución o reabrir ---------------------------------------

export async function requesterDecisionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const ticket = await findVisibleTicket(s.user, str(fd, "ticketId", 40));
  if (!ticket || ticket.requesterId !== s.user.id) return { error: "Ticket no encontrado." };
  if (ticket.status !== "RESUELTO") return { error: "Solo se puede confirmar o reabrir un ticket resuelto." };

  const decision = str(fd, "decision", 10);
  const reason = str(fd, "reason", 5000);
  if (decision === "reabrir" && reason.length < 5) return { error: "Cuéntenos por qué sigue el problema." };
  const to: TicketStatus = decision === "cerrar" ? "CERRADO" : decision === "reabrir" ? "EN_PROGRESO" : ticket.status;
  if (to === ticket.status) return { error: "Acción no válida." };

  await db.$transaction([
    db.ticket.update({ where: { id: ticket.id }, data: { status: to, ...statusDates(to) } }),
    db.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "ESTADO", fromValue: ticket.status, toValue: to } }),
    ...(reason ? [db.ticketComment.create({ data: { ticketId: ticket.id, authorId: s.user.id, body: reason } })] : []),
  ]);
  await recomputeTicketSla(ticket.id);
  await tellTicket(ticket.id, s.user.id, (t) => (to === "CERRADO" ? `El solicitante cerró el ticket #${t.number}` : `El solicitante reabrió el ticket #${t.number}`), reason ? `${s.user.name}: ${reason.slice(0, 300)}` : null);
  revalidatePath(`/tickets/${ticket.id}`);
  return { ok: to === "CERRADO" ? "Gracias. El ticket quedó cerrado." : "El ticket se reabrió." };
}

// --- Observadores ------------------------------------------------------------------

export async function addWatcherAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const ticket = await findVisibleTicket(s.user, str(fd, "ticketId", 40));
  if (!ticket) return { error: "Ticket no encontrado." };
  // Pueden agregar observadores el personal de TI y el solicitante.
  if (!isStaff(s.user.role) && ticket.requesterId !== s.user.id) return { error: "Solo TI o el solicitante pueden agregar observadores." };

  const userId = str(fd, "userId", 40);
  if (userId === ticket.requesterId) return { error: "El solicitante ya sigue el ticket." };
  // El observador debe poder ver la empresa del ticket: personal de TI o usuario de esa empresa.
  const candidate = await db.user.findFirst({
    where: {
      id: userId,
      active: true,
      OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId: ticket.companyId } } }],
    },
    select: { id: true, name: true },
  });
  if (!candidate) return { error: "Esa persona no puede ver tickets de esta empresa." };

  const exists = await db.ticketWatcher.findUnique({ where: { ticketId_userId: { ticketId: ticket.id, userId } } });
  if (exists) return { error: "Ya es observador." };
  await db.$transaction([
    db.ticketWatcher.create({ data: { ticketId: ticket.id, userId, addedById: s.user.id } }),
    db.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "OBSERVADOR", toValue: candidate.name } }),
  ]);
  await notify([userId], { title: `Ahora observa el ticket #${ticket.number}`, body: `«${ticket.title}» · ${ticket.company.name}\nLo agregó ${s.user.name}. Recibirá los avisos de este ticket.`, link: `/tickets/${ticket.id}` }, s.user.id);
  revalidatePath(`/tickets/${ticket.id}`);
  return { ok: `${candidate.name} ahora observa el ticket.` };
}

export async function removeWatcherAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const ticket = await findVisibleTicket(s.user, str(fd, "ticketId", 40));
  if (!ticket) return { error: "Ticket no encontrado." };
  const userId = str(fd, "userId", 40);
  // TI, el solicitante o el propio observador pueden quitarlo.
  if (!isStaff(s.user.role) && ticket.requesterId !== s.user.id && userId !== s.user.id) return { error: "No tiene permiso." };
  const w = await db.ticketWatcher.findUnique({
    where: { ticketId_userId: { ticketId: ticket.id, userId } },
    include: { user: { select: { name: true } } },
  });
  if (!w) return { error: "No es observador." };
  await db.$transaction([
    db.ticketWatcher.delete({ where: { ticketId_userId: { ticketId: ticket.id, userId } } }),
    db.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "OBSERVADOR", fromValue: w.user.name } }),
  ]);
  if (userId === s.user.id && !isStaff(s.user.role) && ticket.requesterId !== s.user.id) redirect("/tickets");
  revalidatePath(`/tickets/${ticket.id}`);
  return { ok: "Observador quitado." };
}
