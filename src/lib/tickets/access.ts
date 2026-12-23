import "server-only";
// Reglas de acceso a tickets. Toda lectura o cambio de un ticket pasa por aquí.
//  - Personal de TI (TECNICO / ADMINISTRADOR): cualquier ticket de cualquier empresa activa.
//  - USUARIO: los tickets que él creó o en los que es observador, en empresas a las que pertenece.
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCompanyContext, isStaff, requireUser } from "@/lib/auth/dal";
import type { Prisma } from "@/generated/prisma/client";

export type Viewer = Awaited<ReturnType<typeof requireUser>>["user"];

/** Usuario actual, con la empresa activa (obligatoria para USUARIO). */
export async function requireTicketViewer() {
  const s = await requireUser();
  const ctx = await getCompanyContext();
  if (!isStaff(s.user.role) && !ctx) redirect("/empresa");
  return { session: s, user: s.user, staff: isStaff(s.user.role), company: ctx?.company ?? null };
}

/** Filtro base: qué tickets puede ver este usuario. */
export function visibleTicketsWhere(user: Viewer): Prisma.TicketWhereInput {
  if (isStaff(user.role)) return { company: { active: true } };
  return {
    OR: [{ requesterId: user.id }, { watchers: { some: { userId: user.id } } }],
    company: { active: true, memberships: { some: { userId: user.id } } },
  };
}

/** Carga un ticket solo si el usuario puede verlo; si no, null (sin revelar si existe). */
export async function findVisibleTicket(user: Viewer, ticketId: string) {
  if (!/^[a-z0-9]{20,40}$/.test(ticketId)) return null;
  return db.ticket.findFirst({
    where: { id: ticketId, ...visibleTicketsWhere(user) },
    include: {
      company: { select: { id: true, name: true } },
      category: { select: { id: true, name: true, linkUrl: true, linkLabel: true, parent: { select: { name: true, linkUrl: true, linkLabel: true } } } },
      requester: { select: { id: true, name: true, documentNumber: true, email: true, deletedAt: true } },
      assignee: { select: { id: true, name: true } },
      group: { select: { id: true, name: true } },
      asset: { select: { id: true, assetTag: true, type: true, brand: true, model: true, serialNumber: true } },
    },
  });
}

/** Elementos que se pueden escoger en un ticket de esta empresa. */
export function listTicketAssets(companyId: string, holderId?: string) {
  return db.asset.findMany({
    where: { companyId, status: { not: "DADO_DE_BAJA" }, ...(holderId ? { assignedToId: holderId } : {}) },
    select: { id: true, assetTag: true, type: true, brand: true, model: true, parentId: true, assignedTo: { select: { id: true, name: true } } },
    orderBy: [{ assignedTo: { name: "asc" } }, { type: "asc" }, { assetTag: "asc" }],
  });
}

/** Personal de TI al que se puede asignar un ticket. */
export function listStaff() {
  return db.user.findMany({
    where: { active: true, role: { in: ["TECNICO", "ADMINISTRADOR"] } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

/** Personas que pueden ser solicitantes en una empresa (usuarios de la empresa y personal de TI). */
export function listRequesters(companyId: string) {
  return db.user.findMany({
    where: {
      active: true,
      OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId } } }],
    },
    select: { id: true, name: true, documentNumber: true },
    orderBy: { name: "asc" },
  });
}

/** Categorías activas con sus subcategorías y ANS, para los selectores. */
export function listCategoryTree() {
  return db.ticketCategory.findMany({
    where: { parentId: null, active: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      slaHours: true,
      slaMode: true,
      linkUrl: true,
      linkLabel: true,
      children: { where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, slaHours: true, slaMode: true, linkUrl: true, linkLabel: true } },
    },
  });
}
