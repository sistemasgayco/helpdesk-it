import "server-only";
// Eliminar una persona. Si nunca dejó registros se borra del todo; si tiene
// historial (tickets, compras, actas, movimientos de inventario…) se borran su
// acceso y sus datos personales, y queda solo el nombre y el documento en esos registros.
import { db } from "@/lib/db";
import { ASSET_STATUS_LABEL } from "@/lib/inventory/labels";
import { notify, purchaseApprovers } from "@/lib/notify/notify";
import { autoRouteTicket } from "@/lib/tickets/assign";
import { OPEN_STATUSES } from "@/lib/tickets/labels";
import type { Prisma } from "@/generated/prisma/client";

/** ¿Aparece en algún registro que se deba conservar? */
async function hasHistory(tx: Prisma.TransactionClient, id: string) {
  const { _count } = await tx.user.findUniqueOrThrow({
    where: { id },
    select: {
      _count: {
        select: {
          ticketsRequested: true, ticketsAssigned: true, comments: true, ticketEvents: true, watchersAdded: true,
          purchaseRequests: true, purchaseApprovals: true, purchasesToReview: true, attachments: true,
          assetEvents: true, documentsReceived: true, documentsCreated: true, documentsSignedTi: true,
        },
      },
    },
  });
  return Object.values(_count).some((n) => n > 0);
}

export type DeleteResult = { name: string; documentNumber: string; kept: boolean; assets: number; tickets: number; purchases: number };

export async function deleteUser(userId: string, actorId: string): Promise<DeleteResult | null> {
  const r = await db.$transaction(
    async (tx) => {
      const user = await tx.user.findFirst({ where: { id: userId, deletedAt: null }, select: { name: true, documentNumber: true } });
      if (!user) return null;

      // Primero se corta el acceso.
      await tx.user.update({ where: { id: userId }, data: { active: false } });
      await tx.session.deleteMany({ where: { userId } });

      // Equipos: vuelven a bodega, con el movimiento en su historial.
      const assets = await tx.asset.findMany({ where: { assignedToId: userId }, select: { id: true, status: true } });
      for (const a of assets) {
        const status = a.status === "EN_USO" ? "EN_BODEGA" : a.status;
        await tx.asset.update({ where: { id: a.id }, data: { assignedToId: null, status } });
        await tx.assetEvent.create({ data: { assetId: a.id, actorId, type: "DEVUELTO", fromValue: user.name, toValue: ASSET_STATUS_LABEL[status], note: "Se eliminó el usuario" } });
      }

      // Tickets abiertos que atendía: quedan sin responsable (después se reparten en su grupo).
      const tickets = await tx.ticket.findMany({ where: { assigneeId: userId, status: { in: OPEN_STATUSES } }, select: { id: true } });
      for (const t of tickets) {
        await tx.ticket.update({ where: { id: t.id }, data: { assigneeId: null } });
        await tx.ticketEvent.create({ data: { ticketId: t.id, actorId, type: "ASIGNACION", fromValue: user.name, toValue: null } });
      }

      // Compras que esperaban su visto bueno como director: siguen a Gerencia.
      const purchases = await tx.purchaseRequest.findMany({
        where: { directorId: userId, status: "PENDIENTE_DIRECTOR" },
        select: { id: true, number: true, title: true, companyId: true, requesterId: true, ticketId: true },
      });
      for (const p of purchases) {
        await tx.purchaseRequest.update({ where: { id: p.id }, data: { status: "PENDIENTE", directorId: null } });
        if (p.ticketId) {
          await tx.ticketEvent.create({ data: { ticketId: p.ticketId, actorId, type: "COMPRA", toValue: `pasó la compra OC-${p.number} a Gerencia porque se eliminó al director de área (${user.name})` } });
        }
      }

      const kept = await hasHistory(tx, userId);
      if (kept) {
        await tx.membership.deleteMany({ where: { userId } });
        await tx.techGroupMember.deleteMany({ where: { userId } });
        await tx.ticketWatcher.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
        await tx.user.updateMany({ where: { directorId: userId }, data: { directorId: null } });
        await tx.user.update({
          where: { id: userId },
          data: {
            deletedAt: new Date(),
            email: `${userId}@eliminado.invalid`, // libera el correo para otra persona
            passwordHash: null, mustChangePassword: false, mfaEnabled: false, mfaSecretEnc: null, mfaLastUsedStep: null,
            // Los documentos ya firmados guardan su propia copia de la firma.
            signaturePng: null, signatureAt: null,
            canApprovePurchases: false, directorId: null, areaId: null, windowsUser: null, emailNotifications: false,
          },
        });
      } else {
        await tx.user.delete({ where: { id: userId } });
      }
      return { ...user, kept, assets, tickets, purchases };
    },
    { timeout: 30_000 },
  );
  if (!r) return null;

  for (const t of r.tickets) await autoRouteTicket(t.id, actorId);
  for (const p of r.purchases) {
    await notify(await purchaseApprovers(p.companyId, [p.requesterId]), { title: `Compra OC-${p.number} por aprobar`, body: `«${p.title}» pasa a Gerencia: ya no tiene director de área.`, link: `/compras/${p.id}` });
  }
  return { name: r.name, documentNumber: r.documentNumber, kept: r.kept, assets: r.assets.length, tickets: r.tickets.length, purchases: r.purchases.length };
}
