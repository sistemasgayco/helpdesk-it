import "server-only";
// Quién ve y quién aprueba compras:
//  - Personal de TI: ve y gestiona todas las compras (no puede aprobar las suyas).
//  - Gerencia (usuarios con "aprueba compras"): ve y decide las compras de las
//    empresas a las que pertenece; si es personal de TI, de todas.
import { db } from "@/lib/db";
import { isStaff } from "@/lib/auth/dal";
import type { Prisma, Role } from "@/generated/prisma/client";

type U = { id: string; role: Role; canApprovePurchases: boolean };

export function canSeePurchases(user: U) {
  return isStaff(user.role) || user.canApprovePurchases;
}

export function visiblePurchasesWhere(user: U): Prisma.PurchaseRequestWhereInput | null {
  if (isStaff(user.role)) return { company: { active: true } };
  if (user.canApprovePurchases) return { company: { active: true, memberships: { some: { userId: user.id } } } };
  return null;
}

export async function findVisiblePurchase(user: U, id: string) {
  const scope = visiblePurchasesWhere(user);
  if (!scope || !/^[a-z0-9]{20,40}$/.test(id)) return null;
  return db.purchaseRequest.findFirst({
    where: { id, ...scope },
    include: {
      company: { select: { id: true, name: true } },
      requester: { select: { id: true, name: true } },
      ticket: { select: { id: true, number: true, title: true, status: true, requester: { select: { id: true, name: true } } } },
      items: { orderBy: { id: "asc" } },
      approvals: { orderBy: { decidedAt: "asc" }, include: { approver: { select: { name: true } } } },
      attachments: { orderBy: { createdAt: "asc" }, include: { uploadedBy: { select: { name: true } } } },
      assets: { select: { id: true, assetTag: true, type: true, assignedTo: { select: { name: true } } } },
    },
  });
}

/** Puede aprobar o rechazar esta solicitud (y nunca la suya propia). */
export function canDecide(user: U, pr: { requesterId: string; status: string }) {
  return user.canApprovePurchases && pr.requesterId !== user.id && pr.status === "PENDIENTE";
}
