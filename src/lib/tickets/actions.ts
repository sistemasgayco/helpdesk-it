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
import { parsePriority, parseStatus } from "./labels";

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

  if (categoryId && !(await db.ticketCategory.findFirst({ where: { id: categoryId, companyId } }))) {
    return { error: "Categoría no válida para esta empresa." };
  }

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

  const ticket = await db.$transaction(async (tx) => {
    // Consecutivo atómico por empresa.
    const { ticketSeq } = await tx.company.update({
      where: { id: companyId },
      data: { ticketSeq: { increment: 1 } },
      select: { ticketSeq: true },
    });
    const t = await tx.ticket.create({
      data: { number: ticketSeq, companyId, title, description, priority, categoryId, requesterId },
    });
    await tx.ticketEvent.create({ data: { ticketId: t.id, actorId: v.user.id, type: "CREADO", toValue: priority } });
    return t;
  });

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
    // Si el ticket esperaba respuesta del usuario y este responde, vuelve a "en progreso".
    if (!staff && ticket.status === "EN_ESPERA") {
      await tx.ticket.update({ where: { id: ticket.id }, data: { status: "EN_PROGRESO" } });
      await tx.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "ESTADO", fromValue: "EN_ESPERA", toValue: "EN_PROGRESO" } });
    }
  });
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
  if (!status || !priority) return { error: "Estado o prioridad no válidos." };

  if (assigneeId && !(await db.user.findFirst({ where: { id: assigneeId, active: true, role: { in: ["TECNICO", "ADMINISTRADOR"] } } }))) {
    return { error: "Solo se puede asignar a personal de TI activo." };
  }
  if (categoryId && !(await db.ticketCategory.findFirst({ where: { id: categoryId, companyId: ticket.companyId } }))) {
    return { error: "Categoría no válida para la empresa del ticket." };
  }

  const events: { type: "ESTADO" | "PRIORIDAD" | "ASIGNACION" | "CATEGORIA"; fromValue: string | null; toValue: string | null }[] = [];
  if (status !== ticket.status) events.push({ type: "ESTADO", fromValue: ticket.status, toValue: status });
  if (priority !== ticket.priority) events.push({ type: "PRIORIDAD", fromValue: ticket.priority, toValue: priority });
  if (assigneeId !== ticket.assigneeId) events.push({ type: "ASIGNACION", fromValue: ticket.assignee?.name ?? null, toValue: assigneeId });
  if (categoryId !== ticket.categoryId) events.push({ type: "CATEGORIA", fromValue: ticket.category?.name ?? null, toValue: categoryId });
  if (events.length === 0) return { ok: "No hubo cambios." };

  // Guardar nombres legibles en el historial.
  const names = new Map<string, string>();
  if (assigneeId) names.set(assigneeId, (await db.user.findUnique({ where: { id: assigneeId }, select: { name: true } }))?.name ?? "");
  if (categoryId) names.set(categoryId, (await db.ticketCategory.findUnique({ where: { id: categoryId }, select: { name: true } }))?.name ?? "");

  await db.$transaction([
    db.ticket.update({
      where: { id: ticket.id },
      data: { status, priority, assigneeId, categoryId, ...(status !== ticket.status ? statusDates(status) : {}) },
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
  revalidatePath(`/tickets/${ticket.id}`);
  return { ok: "Ticket actualizado." };
}

export async function takeTicketAction(fd: FormData) {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/tickets");
  const ticket = await findVisibleTicket(s.user, str(fd, "ticketId", 40));
  if (!ticket) redirect("/tickets");
  if (ticket.assigneeId !== s.user.id && ticket.status !== "CERRADO") {
    const newStatus = ticket.status === "ABIERTO" ? "EN_PROGRESO" : ticket.status;
    await db.$transaction([
      db.ticket.update({ where: { id: ticket.id }, data: { assigneeId: s.user.id, status: newStatus } }),
      db.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "ASIGNACION", fromValue: ticket.assignee?.name ?? null, toValue: s.user.name } }),
      ...(newStatus !== ticket.status
        ? [db.ticketEvent.create({ data: { ticketId: ticket.id, actorId: s.user.id, type: "ESTADO", fromValue: ticket.status, toValue: newStatus } })]
        : []),
    ]);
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
  revalidatePath(`/tickets/${ticket.id}`);
  return { ok: to === "CERRADO" ? "Gracias. El ticket quedó cerrado." : "El ticket se reabrió." };
}
