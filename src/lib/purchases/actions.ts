"use server";
// Compras y repuestos: TI solicita con cotización; si quien solicita tiene
// director de área, el director aprueba primero; luego Gerencia aprueba o rechaza,
// TI registra la compra y la recepción. Si viene de un ticket, el ticket queda
// "En espera de repuesto" (ANS en pausa) hasta que llega o se rechaza.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { isStaff, requireUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/auth/actions";
import type { AttachmentKind, Prisma } from "@/generated/prisma/client";
import { discardFiles, filesFrom, storeFiles, validateFiles } from "@/lib/files";
import { findVisibleTicket } from "@/lib/tickets/access";
import { recomputeTicketSla } from "@/lib/sla/sla";
import { decisionStage, findVisiblePurchase } from "./access";
import { OPEN_PURCHASE_STATUSES, money } from "./labels";
import { notify, purchaseApprovers } from "@/lib/notify/notify";

const MAX_ITEMS = 10;

function str(fd: FormData, name: string, max = 200): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

async function requireStaffUser() {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/panel?sin-permiso=1");
  return s.user;
}

/** Lee las filas de ítems del formulario (desc_N, qty_N, price_N). */
function readItems(fd: FormData) {
  const items: { description: string; quantity: number; unitPrice: number; assetType: string | null }[] = [];
  for (let i = 0; i < MAX_ITEMS; i++) {
    const description = str(fd, `desc_${i}`, 300);
    const qtyRaw = str(fd, `qty_${i}`, 6);
    const priceRaw = str(fd, `price_${i}`, 20);
    if (!description && !qtyRaw && !priceRaw) continue;
    const quantity = Number(qtyRaw || "1");
    const unitPrice = Number(priceRaw);
    if (description.length < 2) return { error: `Escriba la descripción del ítem ${i + 1}.` };
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) return { error: `Cantidad no válida en el ítem ${i + 1}.` };
    if (!priceRaw || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice >= 1e11) return { error: `Valor unitario no válido en el ítem ${i + 1}.` };
    items.push({ description, quantity, unitPrice: Math.round(unitPrice * 100) / 100, assetType: str(fd, `type_${i}`, 60) || null });
  }
  if (items.length === 0) return { error: "Agregue al menos un ítem con su valor." };
  return { items, total: Math.round(items.reduce((s, it) => s + it.quantity * it.unitPrice, 0) * 100) / 100 };
}

/**
 * Devuelve el ticket a "En progreso" si estaba esperando repuesto y ya no queda
 * ninguna otra solicitud abierta (pendiente, aprobada o comprada) para ese ticket.
 * Se llama dentro de la transacción, después de cambiar el estado de la solicitud.
 */
async function ticketBackToProgress(tx: Prisma.TransactionClient, ticketId: string, actorId: string) {
  const ticket = await tx.ticket.findUnique({ where: { id: ticketId }, select: { status: true } });
  if (ticket?.status !== "EN_ESPERA_REPUESTO") return;
  const stillOpen = await tx.purchaseRequest.count({ where: { ticketId, status: { in: OPEN_PURCHASE_STATUSES } } });
  if (stillOpen > 0) return;
  await tx.ticket.update({ where: { id: ticketId }, data: { status: "EN_PROGRESO" } });
  await tx.ticketEvent.create({ data: { ticketId, actorId, type: "ESTADO", fromValue: "EN_ESPERA_REPUESTO", toValue: "EN_PROGRESO" } });
}

function revalidate(prId: string, ticketId?: string | null) {
  revalidatePath(`/compras/${prId}`);
  revalidatePath("/compras");
  if (ticketId) revalidatePath(`/tickets/${ticketId}`);
}

// --- Crear solicitud ---------------------------------------------------------------

export async function createPurchaseAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaffUser();
  const ticketId = str(fd, "ticketId", 40) || null;
  let companyId = str(fd, "companyId", 40);
  let ticket: Awaited<ReturnType<typeof findVisibleTicket>> = null;
  if (ticketId) {
    ticket = await findVisibleTicket(user, ticketId);
    if (!ticket) return { error: "Ticket no encontrado." };
    if (ticket.status === "CERRADO" || ticket.status === "RESUELTO") return { error: "El ticket ya está resuelto o cerrado." };
    companyId = ticket.companyId;
  } else if (!(await db.company.findFirst({ where: { id: companyId, active: true }, select: { id: true } }))) {
    return { error: "Elija una empresa activa." };
  }

  const title = str(fd, "title", 150);
  const justification = str(fd, "justification", 5000);
  const supplier = str(fd, "supplier", 150) || null;
  if (title.length < 3) return { error: "Escriba qué se necesita comprar." };
  if (justification.length < 10) return { error: "Explique por qué se necesita (mínimo 10 caracteres)." };
  const parsed = readItems(fd);
  if ("error" in parsed) return { error: parsed.error };

  const quotes = filesFrom(fd, "quotes");
  if (quotes.length === 0) return { error: "Adjunte al menos una cotización." };
  const valid = await validateFiles(quotes);
  if ("error" in valid) return valid;
  // Director de área de quien solicita (si tiene uno activo): aprueba antes que Gerencia.
  const me = await db.user.findUnique({ where: { id: user.id }, select: { director: { select: { id: true, active: true } } } });
  const directorId = me?.director?.active ? me.director.id : null;

  const stored = await storeFiles(valid.ok);

  let pr;
  try {
    pr = await db.$transaction(async (tx) => {
      const p = await tx.purchaseRequest.create({
        data: {
          companyId,
          requesterId: user.id,
          ticketId,
          kind: ticketId ? "REPUESTO" : "COMPRA",
          title,
          justification,
          supplier,
          total: parsed.total,
          status: directorId ? "PENDIENTE_DIRECTOR" : "PENDIENTE",
          directorId,
          submittedAt: new Date(),
          items: { create: parsed.items },
          attachments: { create: stored.map((f) => ({ ...f, kind: "COTIZACION" as AttachmentKind, uploadedById: user.id })) },
        },
      });
      if (ticket) {
        await tx.ticketEvent.create({ data: { ticketId: ticket.id, actorId: user.id, type: "COMPRA", toValue: `solicitó repuesto «${title}» (OC-${p.number}), ${directorId ? "pendiente de aprobación del director de área" : "pendiente de aprobación de Gerencia"}` } });
        if (ticket.status !== "EN_ESPERA_REPUESTO") {
          await tx.ticket.update({ where: { id: ticket.id }, data: { status: "EN_ESPERA_REPUESTO", firstResponseAt: ticket.firstResponseAt ?? new Date() } });
          await tx.ticketEvent.create({ data: { ticketId: ticket.id, actorId: user.id, type: "ESTADO", fromValue: ticket.status, toValue: "EN_ESPERA_REPUESTO" } });
        }
      }
      return p;
    });
  } catch (e) {
    await discardFiles(stored);
    throw e;
  }
  if (ticket) await recomputeTicketSla(ticket.id);
  await audit({ action: "purchase.created", actorId: user.id, companyId, targetId: pr.id, detail: { number: pr.number, total: parsed.total, ticketId } });
  const summary = `${user.name} solicita «${title}» por ${money.format(parsed.total)}.`;
  await notify(
    directorId ? [directorId] : await purchaseApprovers(companyId, [user.id]),
    { title: `Compra OC-${pr.number} por aprobar${directorId ? " (director de área)" : ""}`, body: summary, link: `/compras/${pr.id}` },
    user.id,
  );
  if (ticket) await notify([ticket.requesterId, ticket.assigneeId], { title: `Ticket #${ticket.number}: en espera de repuesto`, body: `Se pidió «${title}». El ticket sigue cuando llegue.`, link: `/tickets/${ticket.id}` }, user.id);
  redirect(`/compras/${pr.id}`);
}

// --- Más cotizaciones / facturas -------------------------------------------------------

export async function addPurchaseFilesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaffUser();
  const pr = await findVisiblePurchase(user, str(fd, "purchaseId", 40));
  if (!pr) return { error: "Solicitud no encontrada." };
  if (pr.status === "CANCELADA" || pr.status === "RECHAZADA") return { error: "La solicitud ya está cerrada." };
  const pending = pr.status === "PENDIENTE" || pr.status === "PENDIENTE_DIRECTOR";
  const kind: AttachmentKind = str(fd, "kind", 20) === "FACTURA" ? "FACTURA" : pending ? "COTIZACION" : "OTRO";
  const files = filesFrom(fd, "files");
  if (files.length === 0) return { error: "Elija el archivo." };
  if (pr.attachments.length + files.length > 20) return { error: "La solicitud ya tiene demasiados archivos." };
  const valid = await validateFiles(files);
  if ("error" in valid) return valid;
  const stored = await storeFiles(valid.ok);
  try {
    await db.attachment.createMany({ data: stored.map((f) => ({ ...f, kind, purchaseRequestId: pr.id, uploadedById: user.id })) });
  } catch (e) {
    await discardFiles(stored);
    throw e;
  }
  await audit({ action: "file.uploaded", actorId: user.id, companyId: pr.companyId, targetId: pr.id, detail: { count: stored.length, kind } });
  revalidate(pr.id);
  return { ok: "Archivo agregado." };
}

// --- Gerencia: aprobar o rechazar -------------------------------------------------------

export async function decidePurchaseAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const pr = await findVisiblePurchase(s.user, str(fd, "purchaseId", 40));
  if (!pr) return { error: "Solicitud no encontrada." };
  if (pr.requesterId === s.user.id) return { error: "No puede aprobar una solicitud hecha por usted." };
  const stage = decisionStage(s.user, { ...pr, approvals: pr.approvals });
  if (!stage) {
    if (pr.status === "PENDIENTE" && pr.approvals.some((a) => a.approverId === s.user.id)) return { error: "Usted ya aprobó esta solicitud como director; la decisión de Gerencia la toma otra persona." };
    if (pr.status === "PENDIENTE" || pr.status === "PENDIENTE_DIRECTOR") return { error: "No le corresponde decidir esta solicitud." };
    return { error: "Esta solicitud ya fue decidida." };
  }

  const decision = str(fd, "decision", 10);
  if (decision !== "aprobar" && decision !== "rechazar") return { error: "Acción no válida." };
  const approved = decision === "aprobar";
  const comment = str(fd, "comment", 2000) || null;
  if (!approved && (!comment || comment.length < 5)) return { error: "Indique el motivo del rechazo." };
  // La cotización la elige Gerencia (decisión final).
  const quoteId = stage === "GERENCIA" ? str(fd, "quoteId", 40) || null : null;
  if (quoteId && !pr.attachments.some((a) => a.id === quoteId && a.kind === "COTIZACION")) return { error: "Cotización no válida." };
  const quoteName = quoteId ? pr.attachments.find((a) => a.id === quoteId)?.fileName : null;

  const from = stage === "DIRECTOR" ? "PENDIENTE_DIRECTOR" : "PENDIENTE";
  const to = !approved ? "RECHAZADA" : stage === "DIRECTOR" ? "PENDIENTE" : "APROBADA";
  const final = to !== "PENDIENTE";
  const who = stage === "DIRECTOR" ? "el director de área" : "Gerencia";

  const done = await db.$transaction(async (tx) => {
    // Cambio condicionado al estado: si dos personas deciden a la vez, solo cuenta la primera.
    const { count } = await tx.purchaseRequest.updateMany({
      where: { id: pr.id, status: from },
      data: { status: to, ...(final ? { decidedAt: new Date(), selectedQuoteId: approved ? quoteId : null } : {}) },
    });
    if (!count) return false;
    await tx.purchaseApproval.create({ data: { requestId: pr.id, approverId: s.user.id, stage, approved, comment } });
    if (pr.ticket) {
      await tx.ticketEvent.create({
        data: {
          ticketId: pr.ticket.id,
          actorId: s.user.id,
          type: "COMPRA",
          toValue: approved
            ? stage === "DIRECTOR"
              ? `aprobó como director de área la compra OC-${pr.number}; pasa a Gerencia`
              : `aprobó la compra OC-${pr.number}${quoteName ? ` (cotización «${quoteName}»)` : ""}`
            : `rechazó la compra OC-${pr.number}: ${comment}`,
        },
      });
      if (!approved) await ticketBackToProgress(tx, pr.ticket.id, s.user.id);
    }
    return true;
  });
  if (!done) return { error: "Esta solicitud ya fue decidida." };
  if (pr.ticket && !approved) await recomputeTicketSla(pr.ticket.id);
  await audit({
    action: approved ? (stage === "DIRECTOR" ? "purchase.director_approved" : "purchase.approved") : "purchase.rejected",
    actorId: s.user.id,
    companyId: pr.companyId,
    targetId: pr.id,
    detail: { number: pr.number, stage },
  });

  const link = `/compras/${pr.id}`;
  if (approved && stage === "DIRECTOR") {
    await notify(await purchaseApprovers(pr.companyId, [pr.requesterId, s.user.id]), { title: `Compra OC-${pr.number} por aprobar`, body: `${pr.requester.name} solicita «${pr.title}» por ${money.format(Number(pr.total))}. Ya la aprobó el director de área (${s.user.name}).`, link }, s.user.id);
    await notify([pr.requesterId], { title: `OC-${pr.number}: aprobada por el director, pasa a Gerencia`, body: comment, link }, s.user.id);
  } else {
    const verdict = approved ? "aprobada" : "rechazada";
    await notify(
      [pr.requesterId, pr.ticket?.assigneeId, ...(stage === "GERENCIA" ? [pr.directorId] : [])],
      { title: `Compra OC-${pr.number} ${verdict} por ${who}`, body: comment ? `${s.user.name}: ${comment}` : `Decisión de ${s.user.name}.`, link },
      s.user.id,
    );
    if (pr.ticket && !approved) await notify([pr.ticket.requester.id], { title: `Ticket #${pr.ticket.number}: el repuesto no fue aprobado`, body: "TI retoma su ticket.", link: `/tickets/${pr.ticket.id}` }, s.user.id);
  }
  revalidate(pr.id, pr.ticket?.id);
  return { ok: approved ? (stage === "DIRECTOR" ? "Aprobada. Pasa a Gerencia." : "Compra aprobada.") : "Compra rechazada." };
}

// --- TI: comprada, recibida, cancelada ---------------------------------------------------

export async function advancePurchaseAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaffUser();
  const pr = await findVisiblePurchase(user, str(fd, "purchaseId", 40));
  if (!pr) return { error: "Solicitud no encontrada." };
  const step = str(fd, "step", 20);
  const note = str(fd, "note", 1000);

  const transitions = {
    comprada: { from: ["APROBADA"], to: "COMPRADA", date: "purchasedAt", action: "purchase.purchased", text: `registró la compra OC-${pr.number}` },
    recibida: { from: ["COMPRADA"], to: "RECIBIDA", date: "receivedAt", action: "purchase.received", text: `recibió lo comprado en la OC-${pr.number}` },
    cancelar: { from: ["PENDIENTE_DIRECTOR", "PENDIENTE", "APROBADA"], to: "CANCELADA", date: null, action: "purchase.cancelled", text: `canceló la solicitud OC-${pr.number}` },
  } as const;
  const t = transitions[step as keyof typeof transitions];
  if (!t) return { error: "Acción no válida." };
  if (!(t.from as readonly string[]).includes(pr.status)) return { error: "La solicitud no está en un estado que permita esta acción." };
  if (step === "cancelar" && note.length < 5) return { error: "Indique el motivo de la cancelación." };

  const ok = await db.$transaction(async (tx) => {
    const { count } = await tx.purchaseRequest.updateMany({
      where: { id: pr.id, status: pr.status },
      data: { status: t.to, ...(t.date ? { [t.date]: new Date() } : {}) },
    });
    if (!count) return false;
    if (pr.ticket) {
      await tx.ticketEvent.create({ data: { ticketId: pr.ticket.id, actorId: user.id, type: "COMPRA", toValue: note ? `${t.text}: ${note}` : t.text } });
      // Al recibir el repuesto o cancelar la compra, el técnico retoma el ticket.
      if (t.to === "RECIBIDA" || t.to === "CANCELADA") await ticketBackToProgress(tx, pr.ticket.id, user.id);
    }
    return true;
  });
  if (!ok) return { error: "La solicitud cambió mientras tanto. Recargue la página." };
  if (pr.ticket && (t.to === "RECIBIDA" || t.to === "CANCELADA")) await recomputeTicketSla(pr.ticket.id);
  await audit({ action: t.action, actorId: user.id, companyId: pr.companyId, targetId: pr.id, detail: { number: pr.number } });
  const label = { COMPRADA: "comprada", RECIBIDA: "recibida", CANCELADA: "cancelada" }[t.to];
  const waiting = pr.status === "PENDIENTE_DIRECTOR" ? [pr.directorId] : pr.status === "PENDIENTE" ? await purchaseApprovers(pr.companyId, [pr.requesterId]) : [];
  await notify([pr.requesterId, pr.ticket?.assigneeId, ...(t.to === "CANCELADA" ? waiting : [])], { title: `Compra OC-${pr.number} ${label}`, body: note || null, link: `/compras/${pr.id}` }, user.id);
  if (pr.ticket && t.to === "RECIBIDA") await notify([pr.ticket.requester.id], { title: `Ticket #${pr.ticket.number}: llegó el repuesto`, body: `«${pr.title}» ya se recibió; TI continúa con su ticket.`, link: `/tickets/${pr.ticket.id}` }, user.id);
  revalidate(pr.id, pr.ticket?.id);
  return { ok: "Solicitud actualizada." };
}
