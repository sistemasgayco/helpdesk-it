"use server";
// Acciones de administración. Cada una comprueba rol y empresa en el servidor;
// la empresa siempre sale de la sesión, nunca del formulario.
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requirePlatformAdmin, requireRole } from "@/lib/auth/dal";
import { generateTempPassword, hashPassword, normalizeDocument } from "@/lib/auth/password";
import { revokeUserSessions } from "@/lib/auth/session";
import type { FormState } from "@/lib/auth/actions";
import type { Role } from "@/generated/prisma/client";

const ROLES: Role[] = ["USUARIO", "TECNICO", "ADMINISTRADOR"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(fd: FormData, name: string, max = 200): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function parseRole(v: string): Role | null {
  return (ROLES as string[]).includes(v) ? (v as Role) : null;
}

/**
 * Un administrador de empresa solo puede restablecer credenciales de usuarios
 * que pertenecen ÚNICAMENTE a su empresa (así no puede tomar el control de
 * cuentas de otras empresas). El administrador de plataforma puede siempre.
 */
async function canManageCredentials(actorIsPlatformAdmin: boolean, companyId: string, targetId: string) {
  if (actorIsPlatformAdmin) return true;
  const target = await db.user.findUnique({
    where: { id: targetId },
    select: { isPlatformAdmin: true, memberships: { select: { companyId: true } } },
  });
  if (!target || target.isPlatformAdmin) return false;
  return target.memberships.length > 0 && target.memberships.every((m) => m.companyId === companyId);
}

// --- Usuarios de la empresa activa --------------------------------------------

export async function createOrAddUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireRole("ADMINISTRADOR");
  const name = str(fd, "name", 120);
  const documentNumber = normalizeDocument(str(fd, "document", 40));
  const email = str(fd, "email", 254).toLowerCase();
  const role = parseRole(str(fd, "role", 20));
  if (!documentNumber) return { error: "Número de documento no válido: use solo números y letras (4 a 20)." };
  if (!role) return { error: "Rol no válido." };

  // El documento identifica a la persona en toda la plataforma.
  const existing = await db.user.findUnique({ where: { documentNumber }, select: { id: true } });
  if (existing) {
    const already = await db.membership.findUnique({
      where: { userId_companyId: { userId: existing.id, companyId: ctx.company.id } },
    });
    if (already) return { error: "Ese usuario ya pertenece a esta empresa." };
    await db.membership.create({ data: { userId: existing.id, companyId: ctx.company.id, role } });
    await audit({ action: "user.added", actorId: ctx.user.id, companyId: ctx.company.id, targetId: existing.id, detail: { role } });
    revalidatePath("/admin/usuarios");
    return { ok: `El usuario ya existía en la plataforma; se agregó a ${ctx.company.name}. Entra con su contraseña actual.` };
  }

  if (name.length < 2) return { error: "Escriba el nombre completo." };
  if (!EMAIL_RE.test(email)) return { error: "Correo no válido." };
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
    return { error: "Ese correo ya está registrado con otro número de documento." };
  }
  const temp = generateTempPassword();
  const user = await db.user.create({
    data: {
      name,
      documentNumber,
      email,
      passwordHash: await hashPassword(temp),
      mustChangePassword: true,
      memberships: { create: { companyId: ctx.company.id, role } },
    },
  });
  await audit({ action: "user.created", actorId: ctx.user.id, companyId: ctx.company.id, targetId: user.id, detail: { role } });
  revalidatePath("/admin/usuarios");
  return { ok: `Usuario creado. Contraseña temporal (cópiela ahora, no se volverá a mostrar): ${temp}` };
}

export async function changeRoleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireRole("ADMINISTRADOR");
  const userId = str(fd, "userId", 40);
  const role = parseRole(str(fd, "role", 20));
  if (!role) return { error: "Rol no válido." };
  if (userId === ctx.user.id) return { error: "No puede cambiar su propio rol." };
  const { count } = await db.membership.updateMany({ where: { userId, companyId: ctx.company.id }, data: { role } });
  if (count === 0) return { error: "El usuario no pertenece a esta empresa." };
  await audit({ action: "user.role_changed", actorId: ctx.user.id, companyId: ctx.company.id, targetId: userId, detail: { role } });
  revalidatePath("/admin/usuarios");
  return { ok: "Rol actualizado." };
}

export async function removeMemberAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireRole("ADMINISTRADOR");
  const userId = str(fd, "userId", 40);
  if (userId === ctx.user.id) return { error: "No puede quitarse a sí mismo de la empresa." };
  const { count } = await db.membership.deleteMany({ where: { userId, companyId: ctx.company.id } });
  if (count === 0) return { error: "El usuario no pertenece a esta empresa." };
  // Las sesiones abiertas en esta empresa pierden el acceso de inmediato.
  await db.session.updateMany({ where: { userId, activeCompanyId: ctx.company.id }, data: { activeCompanyId: null } });
  await audit({ action: "user.removed", actorId: ctx.user.id, companyId: ctx.company.id, targetId: userId });
  revalidatePath("/admin/usuarios");
  return { ok: "Usuario retirado de la empresa." };
}

export async function resetPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireRole("ADMINISTRADOR");
  const userId = str(fd, "userId", 40);
  if (userId === ctx.user.id) return { error: "Para su propia cuenta use «Mi cuenta»." };
  if (!(await canManageCredentials(ctx.user.isPlatformAdmin, ctx.company.id, userId))) {
    return { error: "Este usuario también pertenece a otras empresas: solo el administrador de la plataforma puede restablecerlo." };
  }
  const temp = generateTempPassword();
  await db.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(temp), mustChangePassword: true, passwordChangedAt: new Date() },
  });
  await revokeUserSessions(userId);
  await audit({ action: "user.password_reset", actorId: ctx.user.id, companyId: ctx.company.id, targetId: userId });
  return { ok: `Contraseña temporal (cópiela ahora): ${temp}` };
}

export async function resetMfaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const ctx = await requireRole("ADMINISTRADOR");
  const userId = str(fd, "userId", 40);
  if (userId === ctx.user.id) return { error: "No puede restablecer su propia verificación en dos pasos." };
  if (!(await canManageCredentials(ctx.user.isPlatformAdmin, ctx.company.id, userId))) {
    return { error: "Este usuario también pertenece a otras empresas: solo el administrador de la plataforma puede restablecerlo." };
  }
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaLastUsedStep: null } }),
    db.mfaRecoveryCode.deleteMany({ where: { userId } }),
  ]);
  await revokeUserSessions(userId);
  await audit({ action: "user.mfa_reset", actorId: ctx.user.id, companyId: ctx.company.id, targetId: userId });
  revalidatePath("/admin/usuarios");
  return { ok: "Listo. En su próximo inicio de sesión deberá configurar de nuevo la app autenticadora." };
}

// --- Empresas (solo administrador de plataforma) ------------------------------

export async function createCompanyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requirePlatformAdmin();
  const name = str(fd, "name", 120);
  const taxId = str(fd, "taxId", 30) || null;
  if (name.length < 2) return { error: "Escriba el nombre de la empresa." };
  if (taxId && (await db.company.findUnique({ where: { taxId } }))) return { error: "Ya existe una empresa con ese NIT." };
  const company = await db.company.create({
    data: { name, taxId, memberships: { create: { userId: s.userId, role: "ADMINISTRADOR" } } },
  });
  await audit({ action: "company.created", actorId: s.userId, companyId: company.id, detail: { name } });
  revalidatePath("/admin/empresas");
  return { ok: `Empresa «${name}» creada. Usted quedó como administrador; elíjala arriba para crear sus usuarios.` };
}

export async function toggleCompanyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requirePlatformAdmin();
  const companyId = str(fd, "companyId", 40);
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) return { error: "Empresa no encontrada." };
  await db.company.update({ where: { id: companyId }, data: { active: !company.active } });
  await audit({ action: "company.updated", actorId: s.userId, companyId, detail: { active: !company.active } });
  revalidatePath("/admin/empresas");
  return { ok: company.active ? "Empresa desactivada: sus usuarios ya no pueden entrar a ella." : "Empresa activada." };
}
