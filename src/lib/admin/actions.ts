"use server";
// Acciones de administración. Solo las puede ejecutar un ADMINISTRADOR de TI;
// cada acción lo comprueba en el servidor y queda en la auditoría.
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/dal";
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

async function activeCompanyIds(ids: string[]) {
  const found = await db.company.findMany({ where: { id: { in: ids }, active: true }, select: { id: true } });
  return found.map((c) => c.id);
}

function done(msg: string): FormState {
  revalidatePath("/admin/usuarios");
  return { ok: msg };
}

// --- Usuarios ------------------------------------------------------------------

export async function createUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const documentNumber = normalizeDocument(str(fd, "document", 40));
  const name = str(fd, "name", 120);
  const email = str(fd, "email", 254).toLowerCase();
  const role = parseRole(str(fd, "role", 20));
  const companyIds = await activeCompanyIds(fd.getAll("companyIds").filter((v): v is string => typeof v === "string").slice(0, 100));

  if (!documentNumber) return { error: "Número de documento no válido: use solo números y letras (4 a 20)." };
  if (name.length < 2) return { error: "Escriba el nombre completo." };
  if (!EMAIL_RE.test(email)) return { error: "Correo no válido." };
  if (!role) return { error: "Rol no válido." };
  if (role === "USUARIO" && companyIds.length === 0) return { error: "Elija al menos una empresa para el usuario." };
  if (await db.user.findUnique({ where: { documentNumber }, select: { id: true } })) {
    return { error: "Ya existe una persona con ese documento. Búsquela en la lista para cambiar su rol o sus empresas." };
  }
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
    return { error: "Ese correo ya está registrado con otro número de documento." };
  }

  const temp = generateTempPassword();
  const user = await db.user.create({
    data: {
      documentNumber,
      name,
      email,
      role,
      passwordHash: await hashPassword(temp),
      mustChangePassword: true,
      // El personal de TI ve todas las empresas: no necesita membresías.
      memberships: role === "USUARIO" ? { create: companyIds.map((companyId) => ({ companyId })) } : undefined,
    },
  });
  await audit({ action: "user.created", actorId: admin.userId, targetId: user.id, detail: { role, companyIds } });
  return done(`Usuario creado. Entra con el documento ${documentNumber} y esta contraseña temporal (cópiela ahora, no se volverá a mostrar): ${temp}`);
}

export async function changeRoleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  const role = parseRole(str(fd, "role", 20));
  if (!role) return { error: "Rol no válido." };
  if (userId === admin.userId) return { error: "No puede cambiar su propio rol." };
  const { count } = await db.user.updateMany({ where: { id: userId }, data: { role } });
  if (count === 0) return { error: "Usuario no encontrado." };
  // Un cambio de privilegios obliga a volver a iniciar sesión.
  await revokeUserSessions(userId);
  await audit({ action: "user.role_changed", actorId: admin.userId, targetId: userId, detail: { role } });
  return done("Rol actualizado. La persona debe volver a iniciar sesión.");
}

export async function addCompanyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  const [companyId] = await activeCompanyIds([str(fd, "companyId", 40)]);
  if (!companyId) return { error: "Elija una empresa activa." };
  if (!(await db.user.findUnique({ where: { id: userId }, select: { id: true } }))) return { error: "Usuario no encontrado." };
  await db.membership.upsert({
    where: { userId_companyId: { userId, companyId } },
    create: { userId, companyId },
    update: {},
  });
  await audit({ action: "user.added", actorId: admin.userId, companyId, targetId: userId });
  return done("Empresa agregada.");
}

export async function removeCompanyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  const companyId = str(fd, "companyId", 40);
  const { count } = await db.membership.deleteMany({ where: { userId, companyId } });
  if (count === 0) return { error: "El usuario no pertenece a esa empresa." };
  // Las sesiones abiertas en esa empresa pierden el acceso de inmediato.
  await db.session.updateMany({ where: { userId, activeCompanyId: companyId }, data: { activeCompanyId: null } });
  await audit({ action: "user.removed", actorId: admin.userId, companyId, targetId: userId });
  return done("Empresa quitada.");
}

export async function toggleUserActiveAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  if (userId === admin.userId) return { error: "No puede desactivar su propia cuenta." };
  const user = await db.user.findUnique({ where: { id: userId }, select: { active: true } });
  if (!user) return { error: "Usuario no encontrado." };
  await db.user.update({ where: { id: userId }, data: { active: !user.active } });
  if (user.active) await revokeUserSessions(userId);
  await audit({ action: user.active ? "user.deactivated" : "user.activated", actorId: admin.userId, targetId: userId });
  return done(user.active ? "Cuenta desactivada: ya no puede iniciar sesión." : "Cuenta activada.");
}

export async function resetPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  if (userId === admin.userId) return { error: "Para su propia cuenta use «Mi cuenta»." };
  const temp = generateTempPassword();
  const { count } = await db.user.updateMany({
    where: { id: userId },
    data: { passwordHash: await hashPassword(temp), mustChangePassword: true, passwordChangedAt: new Date() },
  });
  if (count === 0) return { error: "Usuario no encontrado." };
  await revokeUserSessions(userId);
  await audit({ action: "user.password_reset", actorId: admin.userId, targetId: userId });
  return { ok: `Contraseña temporal (cópiela ahora): ${temp}` };
}

export async function resetMfaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  if (userId === admin.userId) return { error: "No puede restablecer su propia verificación en dos pasos." };
  await db.$transaction([
    db.user.updateMany({ where: { id: userId }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaLastUsedStep: null } }),
    db.mfaRecoveryCode.deleteMany({ where: { userId } }),
  ]);
  await revokeUserSessions(userId);
  await audit({ action: "user.mfa_reset", actorId: admin.userId, targetId: userId });
  return done("Listo. En su próximo inicio de sesión deberá configurar de nuevo la app autenticadora.");
}

// --- Empresas --------------------------------------------------------------------

export async function createCompanyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const name = str(fd, "name", 120);
  const taxId = str(fd, "taxId", 30) || null;
  if (name.length < 2) return { error: "Escriba el nombre de la empresa." };
  if (taxId && (await db.company.findUnique({ where: { taxId } }))) return { error: "Ya existe una empresa con ese NIT." };
  const company = await db.company.create({ data: { name, taxId } });
  await audit({ action: "company.created", actorId: admin.userId, companyId: company.id, detail: { name } });
  revalidatePath("/admin/empresas");
  return { ok: `Empresa «${name}» creada.` };
}

export async function toggleCompanyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const companyId = str(fd, "companyId", 40);
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) return { error: "Empresa no encontrada." };
  await db.company.update({ where: { id: companyId }, data: { active: !company.active } });
  await audit({ action: "company.updated", actorId: admin.userId, companyId, detail: { active: !company.active } });
  revalidatePath("/admin/empresas");
  return { ok: company.active ? "Empresa desactivada: nadie puede trabajar en ella." : "Empresa activada." };
}

export async function updateCompanyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const companyId = str(fd, "companyId", 40);
  const name = str(fd, "name", 120);
  const taxId = str(fd, "taxId", 30) || null;
  if (name.length < 2) return { error: "Escriba el nombre de la empresa." };
  if (taxId && (await db.company.findFirst({ where: { taxId, id: { not: companyId } } }))) return { error: "Ya existe otra empresa con ese NIT." };
  const { count } = await db.company.updateMany({ where: { id: companyId }, data: { name, taxId } });
  if (count === 0) return { error: "Empresa no encontrada." };
  await audit({ action: "company.updated", actorId: admin.userId, companyId, detail: { name, taxId } });
  revalidatePath("/admin/empresas");
  return { ok: "Empresa actualizada." };
}

export async function updateUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  const documentNumber = normalizeDocument(str(fd, "document", 40));
  const name = str(fd, "name", 120);
  const email = str(fd, "email", 254).toLowerCase();
  if (!documentNumber) return { error: "Número de documento no válido." };
  if (name.length < 2) return { error: "Escriba el nombre completo." };
  if (!EMAIL_RE.test(email)) return { error: "Correo no válido." };

  const current = await db.user.findUnique({ where: { id: userId }, select: { documentNumber: true } });
  if (!current) return { error: "Usuario no encontrado." };
  if (await db.user.findFirst({ where: { documentNumber, id: { not: userId } }, select: { id: true } })) return { error: "Otro usuario ya tiene ese documento." };
  if (await db.user.findFirst({ where: { email, id: { not: userId } }, select: { id: true } })) return { error: "Otro usuario ya tiene ese correo." };

  await db.user.update({ where: { id: userId }, data: { documentNumber, name, email } });
  const docChanged = current.documentNumber !== documentNumber;
  // Si cambia el documento cambia el usuario de acceso: se cierran sus sesiones.
  if (docChanged && userId !== admin.userId) await revokeUserSessions(userId);
  await audit({ action: "user.updated", actorId: admin.userId, targetId: userId, detail: { documentChanged: docChanged } });
  return done(docChanged ? `Datos guardados. Ahora inicia sesión con el documento ${documentNumber}.` : "Datos guardados.");
}

// --- Categorías de tickets (por empresa) -------------------------------------------

export async function createCategoryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const [companyId] = await activeCompanyIds([str(fd, "companyId", 40)]);
  const name = str(fd, "name", 80);
  if (!companyId) return { error: "Elija una empresa activa." };
  if (name.length < 2) return { error: "Escriba el nombre de la categoría." };
  if (await db.ticketCategory.findUnique({ where: { companyId_name: { companyId, name } } })) return { error: "Esa categoría ya existe en la empresa." };
  await db.ticketCategory.create({ data: { companyId, name } });
  await audit({ action: "category.created", actorId: admin.userId, companyId, detail: { name } });
  revalidatePath("/admin/categorias");
  return { ok: `Categoría «${name}» creada.` };
}

export async function deleteCategoryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const categoryId = str(fd, "categoryId", 40);
  const cat = await db.ticketCategory.findUnique({ where: { id: categoryId }, include: { _count: { select: { tickets: true } } } });
  if (!cat) return { error: "Categoría no encontrada." };
  if (cat._count.tickets > 0) return { error: `No se puede borrar: tiene ${cat._count.tickets} tickets.` };
  await db.ticketCategory.delete({ where: { id: categoryId } });
  await audit({ action: "category.deleted", actorId: admin.userId, companyId: cat.companyId, detail: { name: cat.name } });
  revalidatePath("/admin/categorias");
  return { ok: "Categoría borrada." };
}
