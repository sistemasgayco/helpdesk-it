import "server-only";
import { db } from "@/lib/db";
import { clientIp } from "@/lib/request";
import type { Prisma } from "@/generated/prisma/client";

export type AuditAction =
  | "login.ok"
  | "login.fail"
  | "login.blocked"
  | "mfa.ok"
  | "mfa.fail"
  | "mfa.recovery_used"
  | "mfa.enabled"
  | "mfa.recovery_regenerated"
  | "logout"
  | "sessions.revoked"
  | "password.changed"
  | "company.selected"
  | "company.created"
  | "company.updated"
  | "user.created"
  | "user.welcome"
  | "signature.saved"
  | "signature.cleared"
  | "document.created"
  | "document.updated"
  | "document.signed"
  | "document.voided"
  | "user.added"
  | "user.role_changed"
  | "user.removed"
  | "user.password_reset"
  | "user.mfa_reset"
  | "user.deactivated"
  | "user.activated"
  | "user.unlocked"
  | "user.updated"
  | "user.deleted"
  | "user.restored"
  | "category.created"
  | "category.deleted"
  | "category.updated"
  | "settings.business_hours"
  | "settings.login_lock"
  | "group.created"
  | "group.updated"
  | "group.member_added"
  | "group.member_removed"
  | "asset.created"
  | "asset.updated"
  | "asset.assigned"
  | "asset.returned"
  | "purchase.created"
  | "purchase.approved"
  | "purchase.director_approved"
  | "ocs.sync"
  | "ocs.classified"
  | "ocs.rule"
  | "area.changed"
  | "purchase.rejected"
  | "purchase.cancelled"
  | "purchase.purchased"
  | "purchase.received"
  | "file.uploaded";

export async function audit(entry: {
  action: AuditAction;
  actorId?: string | null;
  companyId?: string | null;
  targetId?: string | null;
  detail?: Prisma.InputJsonValue;
}): Promise<void> {
  try {
    await db.auditLog.create({ data: { ...entry, ip: await clientIp() } });
  } catch (error) {
    // La auditoría nunca debe tumbar la operación, pero sí quedar en el log.
    console.error("No se pudo registrar auditoría", entry.action, error);
  }
}
