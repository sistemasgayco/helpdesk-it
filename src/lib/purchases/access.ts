import "server-only";
// Quién ve y quién aprueba compras:
//  - Personal de TI: ve y gestiona todas las compras (no puede aprobar las suyas).
//  - Director de área: ve y decide primero las solicitudes de las personas a su cargo.
//  - Gerencia (usuarios con "aprueba compras"): ve y decide las compras de las
//    empresas a las que pertenece; si es personal de TI, de todas.
//  - Nadie aprueba su propia solicitud ni aprueba dos veces la misma.
import { db } from "@/lib/db";
import { isStaff } from "@/lib/auth/dal";
import type { Prisma, Role } from "@/generated/prisma/client";

type U = { id: string; role: Role; canApprovePurchases: boolean };

/** ¿Es director de área de alguien o tiene solicitudes asignadas como director? */
export async function isAreaDirector(userId: string) {
  const [reports, reviews] = await Promise.all([
    db.user.count({ where: { directorId: userId } }),
    db.purchaseRequest.count({ where: { directorId: userId } }),
  ]);
  return reports + reviews > 0;
}

export async function canSeePurchases(user: U) {
  return isStaff(user.role) || user.canApprovePurchases || (await isAreaDirector(user.id));
}

export function visiblePurchasesWhere(user: U): Prisma.PurchaseRequestWhereInput {
  if (isStaff(user.role)) return { company: { active: true } };
  const or: Prisma.PurchaseRequestWhereInput[] = [{ directorId: user.id }];
  if (user.canApprovePurchases) or.push({ company: { memberships: { some: { userId: user.id } } } });
  return { company: { active: true }, OR: or };
}

export async function findVisiblePurchase(user: U, id: string) {
  if (!/^[a-z0-9]{20,40}$/.test(id)) return null;
  return db.purchaseRequest.findFirst({
    where: { AND: [{ id }, visiblePurchasesWhere(user)] },
    include: {
      company: { select: { id: true, name: true } },
      requester: { select: { id: true, name: true } },
      director: { select: { id: true, name: true } },
      ticket: { select: { id: true, number: true, title: true, status: true, assigneeId: true, requester: { select: { id: true, name: true } } } },
      items: { orderBy: { id: "asc" } },
      approvals: { orderBy: { decidedAt: "asc" }, include: { approver: { select: { name: true } } } },
      attachments: { orderBy: { createdAt: "asc" }, include: { uploadedBy: { select: { name: true } } } },
      assets: { select: { id: true, assetTag: true, type: true, assignedTo: { select: { name: true } } } },
    },
  });
}

type PR = { requesterId: string; status: string; directorId: string | null; approvals?: { approverId: string }[] };

/** Etapa que esta persona puede decidir ahora en la solicitud, o null. */
export function decisionStage(user: U, pr: PR): "DIRECTOR" | "GERENCIA" | null {
  if (pr.requesterId === user.id) return null;
  if (pr.status === "PENDIENTE_DIRECTOR") return pr.directorId === user.id ? "DIRECTOR" : null;
  if (pr.status === "PENDIENTE" && user.canApprovePurchases && !pr.approvals?.some((a) => a.approverId === user.id)) return "GERENCIA";
  return null;
}

export function canDecide(user: U, pr: PR) {
  return decisionStage(user, pr) !== null;
}

/** Solicitudes que esperan la decisión de esta persona (como director o como Gerencia). */
export function toDecideWhere(user: U): Prisma.PurchaseRequestWhereInput {
  const or: Prisma.PurchaseRequestWhereInput[] = [{ status: "PENDIENTE_DIRECTOR", directorId: user.id }];
  if (user.canApprovePurchases) or.push({ status: "PENDIENTE", approvals: { none: { approverId: user.id } } });
  return { AND: [visiblePurchasesWhere(user), { requesterId: { not: user.id } }, { OR: or }] };
}
