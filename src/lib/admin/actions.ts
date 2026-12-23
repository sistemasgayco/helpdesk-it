"use server";
// Acciones de administración. Solo las puede ejecutar un ADMINISTRADOR de TI;
// cada acción lo comprueba en el servidor y queda en la auditoría.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { mailConfigured } from "@/lib/notify/mail";
import { deleteUser } from "./delete-user";
import { sendWelcome, sendWelcomeBatch, welcomeBatchRunning, welcomePendingWhere } from "./welcome";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/dal";
import { generateTempPassword, hashPassword, normalizeDocument } from "@/lib/auth/password";
import { clearFailedAttempts, getLockMinutes, LOCK_MINUTES, saveLockMinutes } from "@/lib/auth/rate-limit";
import { revokeUserSessions } from "@/lib/auth/session";
import type { FormState } from "@/lib/auth/actions";
import { parseLink } from "@/lib/tickets/category-link";
import type { Role, SlaMode } from "@/generated/prisma/client";
import { saveBusinessHours } from "@/lib/sla/sla";
import { WEEKDAY_LABEL, type DaySchedule } from "@/lib/sla/calendar";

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
  const jobTitle = str(fd, "jobTitle", 120) || null;
  const canApprovePurchases = fd.get("canApprovePurchases") === "on";
  const companyIds = await activeCompanyIds(fd.getAll("companyIds").filter((v): v is string => typeof v === "string").slice(0, 100));

  if (!documentNumber) return { error: "Número de documento no válido: use solo números y letras (4 a 20)." };
  if (name.length < 2) return { error: "Escriba el nombre completo." };
  if (!EMAIL_RE.test(email)) return { error: "Correo no válido." };
  if (!role) return { error: "Rol no válido." };
  if (role === "USUARIO" && companyIds.length === 0) return { error: "Elija al menos una empresa para el usuario." };
  const previous = await db.user.findUnique({ where: { documentNumber }, select: { id: true, deletedAt: true } });
  if (previous && !previous.deletedAt) {
    return { error: "Ya existe una persona con ese documento. Búsquela en la lista para cambiar su rol o sus empresas." };
  }
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
    return { error: "Ese correo ya está registrado con otro número de documento." };
  }

  const temp = generateTempPassword();
  const data = {
    documentNumber,
    name,
    email,
    role,
    jobTitle,
    canApprovePurchases,
    passwordHash: await hashPassword(temp),
    mustChangePassword: true,
    // El personal de TI ve todas las empresas: no necesita membresías.
    memberships: role === "USUARIO" ? { create: companyIds.map((companyId) => ({ companyId })) } : undefined,
  };
  // Si esa persona se había eliminado, vuelve con su historial y un acceso nuevo.
  const user = previous
    ? await db.user.update({ where: { id: previous.id }, data: { ...data, active: true, deletedAt: null, lastLoginAt: null, welcomeSentAt: null, emailNotifications: true } })
    : await db.user.create({ data });
  await audit({ action: previous ? "user.restored" : "user.created", actorId: admin.userId, targetId: user.id, detail: { role, companyIds } });
  return done(`${previous ? "Esta persona se había eliminado: vuelve con su historial." : "Usuario creado."} Entra con el documento ${documentNumber} y esta contraseña temporal (cópiela ahora, no se volverá a mostrar): ${temp}`);
}

export async function changeRoleAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  const role = parseRole(str(fd, "role", 20));
  if (!role) return { error: "Rol no válido." };
  if (userId === admin.userId) return { error: "No puede cambiar su propio rol." };
  const { count } = await db.user.updateMany({ where: { id: userId, deletedAt: null }, data: { role } });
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
  if (!(await db.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true } }))) return { error: "Usuario no encontrado." };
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
  const user = await db.user.findFirst({ where: { id: userId, deletedAt: null }, select: { active: true } });
  if (!user) return { error: "Usuario no encontrado." };
  await db.user.update({ where: { id: userId }, data: { active: !user.active } });
  if (user.active) await revokeUserSessions(userId);
  await audit({ action: user.active ? "user.deactivated" : "user.activated", actorId: admin.userId, targetId: userId });
  return done(user.active ? "Cuenta desactivada: ya no puede iniciar sesión." : "Cuenta activada.");
}

/** Quita de inmediato el bloqueo por intentos fallidos. No cambia la contraseña ni la verificación en dos pasos. */
export async function unlockUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const user = await db.user.findFirst({ where: { id: str(fd, "userId", 40), deletedAt: null }, select: { id: true, documentNumber: true } });
  if (!user) return { error: "Usuario no encontrado." };
  const cleared = await clearFailedAttempts(user);
  await audit({ action: "user.unlocked", actorId: admin.userId, targetId: user.id, detail: { cleared } });
  return done("Desbloqueado: ya puede volver a iniciar sesión.");
}

/** Elimina a la persona. La página se recarga porque su fila desaparece. */
export async function deleteUserAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  if (userId === admin.userId) return { error: "No puede eliminar su propia cuenta." };
  if (fd.get("confirm") !== "on") return { error: "Marque la casilla para confirmar." };
  const r = await deleteUser(userId, admin.userId);
  if (!r) return { error: "Usuario no encontrado." };
  await audit({ action: "user.deleted", actorId: admin.userId, targetId: userId, detail: r });
  revalidatePath("/admin/usuarios");
  const back = new URLSearchParams();
  for (const k of ["q", "empresa"]) if (str(fd, k, 100)) back.set(k, str(fd, k, 100));
  back.set("eliminado", userId);
  redirect(`/admin/usuarios?${back}`);
}

export async function resetPasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId", 40);
  if (userId === admin.userId) return { error: "Para su propia cuenta use «Mi cuenta»." };
  const temp = generateTempPassword();
  const { count } = await db.user.updateMany({
    where: { id: userId, deletedAt: null },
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
  const jobTitle = str(fd, "jobTitle", 120) || null;
  const canApprovePurchases = fd.get("canApprovePurchases") === "on";
  const directorId = str(fd, "directorId", 40) || null;
  const areaId = str(fd, "areaId", 40) || null;
  const windowsUser = str(fd, "windowsUser", 100) || null;
  if (!documentNumber) return { error: "Número de documento no válido." };
  if (windowsUser && !/^[\w.\-\\@]+$/.test(windowsUser)) return { error: "Usuario de Windows no válido." };
  if (areaId) {
    const target = await db.user.findUnique({ where: { id: userId }, select: { role: true, memberships: { select: { companyId: true } } } });
    const area = await db.area.findFirst({ where: { id: areaId, active: true }, select: { companyId: true } });
    if (!area || !target || (target.role === "USUARIO" && !target.memberships.some((m) => m.companyId === area.companyId))) return { error: "El área no es de una empresa de esta persona." };
  }
  if (directorId) {
    if (directorId === userId) return { error: "Una persona no puede ser su propio director." };
    if (!(await db.user.findFirst({ where: { id: directorId, active: true }, select: { id: true } }))) return { error: "El director elegido no está activo." };
    // Evita ciclos (A dirige a B y B dirige a A).
    let cur: string | null = directorId;
    for (let i = 0; cur && i < 20; i++) {
      if (cur === userId) return { error: "Esa asignación crearía un ciclo de directores." };
      cur = (await db.user.findUnique({ where: { id: cur }, select: { directorId: true } }))?.directorId ?? null;
    }
  }
  if (name.length < 2) return { error: "Escriba el nombre completo." };
  if (!EMAIL_RE.test(email)) return { error: "Correo no válido." };

  const current = await db.user.findFirst({ where: { id: userId, deletedAt: null }, select: { documentNumber: true } });
  if (!current) return { error: "Usuario no encontrado." };
  const sameDoc = await db.user.findFirst({ where: { documentNumber, id: { not: userId } }, select: { deletedAt: true } });
  if (sameDoc) return { error: sameDoc.deletedAt ? "Ese documento es de una persona eliminada que tiene historial. Para traerla de vuelta use «Crear usuario»." : "Otro usuario ya tiene ese documento." };
  if (await db.user.findFirst({ where: { email, id: { not: userId } }, select: { id: true } })) return { error: "Otro usuario ya tiene ese correo." };

  await db.user.update({ where: { id: userId }, data: { documentNumber, name, email, jobTitle, canApprovePurchases, directorId, areaId, windowsUser } });
  const docChanged = current.documentNumber !== documentNumber;
  // Si cambia el documento cambia el usuario de acceso: se cierran sus sesiones.
  if (docChanged && userId !== admin.userId) await revokeUserSessions(userId);
  await audit({ action: "user.updated", actorId: admin.userId, targetId: userId, detail: { documentChanged: docChanged, jobTitle, canApprovePurchases, directorId } });
  return done(docChanged ? `Datos guardados. Ahora inicia sesión con el documento ${documentNumber}.` : "Datos guardados.");
}

// --- Categorías y subcategorías de TI (comunes a todas las empresas) ----------------

/** Grupo de técnicos válido ("" = sin grupo / hereda). */
async function parseGroup(v: string): Promise<string | null | "invalid"> {
  if (!v) return null;
  return (await db.techGroup.findFirst({ where: { id: v, active: true }, select: { id: true } })) ? v : "invalid";
}

function parseHours(v: string): number | null | "invalid" {
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 2000 ? n : "invalid";
}

function parseSlaMode(v: string): SlaMode | null {
  return v === "MANUAL" || v === "AUTOMATICO" ? v : null;
}

export async function createCategoryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const name = str(fd, "name", 80);
  const parentId = str(fd, "parentId", 40) || null;
  // La categoría principal siempre tiene modo; la subcategoría sin modo hereda.
  const slaMode = parseSlaMode(str(fd, "slaMode", 20)) ?? (parentId ? null : "AUTOMATICO");
  const slaHours = slaMode === "MANUAL" ? null : parseHours(str(fd, "slaHours", 6));
  const groupId = await parseGroup(str(fd, "groupId", 40));
  const requiresAsset = fd.get("requiresAsset") === "on";
  if (name.length < 2) return { error: "Escriba el nombre." };
  if (slaHours === "invalid") return { error: "El ANS debe ser un número entero de horas (1 a 2000)." };
  if (groupId === "invalid") return { error: "Grupo no válido." };
  const linkUrl = parseLink(str(fd, "linkUrl", 1000));
  if (linkUrl === "invalid") return { error: "El enlace debe ser una dirección web completa, por ejemplo https://…" };
  const linkLabel = linkUrl ? str(fd, "linkLabel", 80) || null : null;
  if (!parentId && slaMode !== "MANUAL" && !slaHours) return { error: "Indique el ANS en horas hábiles para la categoría." };
  if (parentId) {
    const parent = await db.ticketCategory.findUnique({ where: { id: parentId }, select: { parentId: true, slaMode: true } });
    if (!parent || parent.parentId) return { error: "Categoría principal no válida." };
    if (parent.slaMode === "MANUAL") {
      if (slaMode === "AUTOMATICO" && !slaHours) return { error: "La categoría es de ANS manual: indique las horas de esta subcategoría automática." };
      if (!slaMode && slaHours) return { error: "La categoría es de ANS manual: para fijar horas elija «Automático»." };
    }
  }
  if (await db.ticketCategory.findFirst({ where: { parentId, name: { equals: name, mode: "insensitive" } } })) {
    return { error: "Ya existe con ese nombre." };
  }
  const c = await db.ticketCategory.create({ data: { name, parentId, slaMode, slaHours, groupId, requiresAsset, linkUrl, linkLabel } });
  await audit({ action: "category.created", actorId: admin.userId, targetId: c.id, detail: { name, parentId, slaMode, slaHours, groupId, requiresAsset, linkUrl, linkLabel } });
  revalidatePath("/admin/categorias");
  return { ok: `«${name}» creada.` };
}

export async function updateCategoryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const id = str(fd, "categoryId", 40);
  const name = str(fd, "name", 80);
  const active = fd.get("active") === "on";
  const requiresAsset = fd.get("requiresAsset") === "on";
  const groupId = await parseGroup(str(fd, "groupId", 40));
  if (groupId === "invalid") return { error: "Grupo no válido." };
  const linkUrl = parseLink(str(fd, "linkUrl", 1000));
  if (linkUrl === "invalid") return { error: "El enlace debe ser una dirección web completa, por ejemplo https://…" };
  const linkLabel = linkUrl ? str(fd, "linkLabel", 80) || null : null;
  const c = await db.ticketCategory.findUnique({ where: { id }, include: { parent: { select: { slaMode: true } }, children: { select: { name: true, slaMode: true, slaHours: true } } } });
  if (!c) return { error: "No encontrada." };
  const slaMode = parseSlaMode(str(fd, "slaMode", 20)) ?? (c.parentId ? null : "AUTOMATICO");
  const slaHours = slaMode === "MANUAL" ? null : parseHours(str(fd, "slaHours", 6));
  if (name.length < 2) return { error: "Escriba el nombre." };
  if (slaHours === "invalid") return { error: "El ANS debe ser un número entero de horas (1 a 2000)." };
  if (!c.parentId && slaMode !== "MANUAL" && !slaHours) return { error: "La categoría principal necesita las horas del ANS automático." };
  if (c.parent?.slaMode === "MANUAL" && slaMode === "AUTOMATICO" && !slaHours) return { error: "La categoría es de ANS manual: indique las horas de esta subcategoría automática." };
  if (!c.parentId && slaMode === "MANUAL") {
    // Una subcategoría automática no puede quedarse sin horas que heredar.
    const orphan = c.children.filter((s) => s.slaMode === "AUTOMATICO" && !s.slaHours).map((s) => `«${s.name}»`);
    if (orphan.length) return { error: `Primero indique las horas de las subcategorías automáticas: ${orphan.join(", ")}.` };
  }
  if (await db.ticketCategory.findFirst({ where: { parentId: c.parentId, id: { not: id }, name: { equals: name, mode: "insensitive" } } })) {
    return { error: "Ya existe otra con ese nombre." };
  }
  await db.ticketCategory.update({ where: { id }, data: { name, slaMode, slaHours, active, groupId, requiresAsset, linkUrl, linkLabel } });
  await audit({ action: "category.updated", actorId: admin.userId, targetId: id, detail: { name, slaMode, slaHours, active, groupId, requiresAsset, linkUrl, linkLabel } });
  revalidatePath("/admin/categorias");
  return { ok: "Guardado. El nuevo ANS y el grupo aplican a los tickets que se creen o recategoricen desde ahora." };
}

export async function deleteCategoryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const id = str(fd, "categoryId", 40);
  const c = await db.ticketCategory.findUnique({ where: { id }, include: { _count: { select: { tickets: true, children: true } } } });
  if (!c) return { error: "No encontrada." };
  if (c._count.children > 0) return { error: "Primero borre o mueva sus subcategorías." };
  if (c._count.tickets > 0) return { error: `Tiene ${c._count.tickets} tickets: desactívela en lugar de borrarla.` };
  await db.ticketCategory.delete({ where: { id } });
  await audit({ action: "category.deleted", actorId: admin.userId, targetId: id, detail: { name: c.name } });
  revalidatePath("/admin/categorias");
  return { ok: "Borrada." };
}

// --- Horario de atención (para el cálculo del ANS) ----------------------------------

export async function saveBusinessHoursAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  const days: DaySchedule[] = [];
  for (let d = 0; d < 7; d++) {
    if (fd.get(`on${d}`) !== "on") { days.push(null); continue; }
    const start = str(fd, `start${d}`, 5), end = str(fd, `end${d}`, 5);
    if (!time.test(start) || !time.test(end) || end <= start) return { error: `Revise el horario de ${WEEKDAY_LABEL[d]}.` };
    days.push({ start, end });
  }
  if (days.every((d) => d === null)) return { error: "Debe haber al menos un día hábil." };
  const extraHolidays = [...new Set(str(fd, "extraHolidays", 5000).split(/[\s,;]+/).filter(Boolean))];
  if (extraHolidays.some((h) => !/^\d{4}-\d{2}-\d{2}$/.test(h) || isNaN(Date.parse(h)))) return { error: "Las fechas adicionales deben tener formato AAAA-MM-DD." };
  await saveBusinessHours({ days, colombiaHolidays: fd.get("colombiaHolidays") === "on", extraHolidays: extraHolidays.sort() });
  await audit({ action: "settings.business_hours", actorId: admin.userId });
  revalidatePath("/admin/horario");
  return { ok: "Horario guardado. Se usa en los cálculos de ANS desde ahora." };
}

// --- Espera por intentos fallidos de inicio de sesión ------------------------------

export async function saveLoginLockAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const raw = str(fd, "minutes", 6);
  const minutes = Number(raw);
  if (!/^\d+$/.test(raw) || minutes < LOCK_MINUTES.min || minutes > LOCK_MINUTES.max) {
    return { error: `Escriba un número entero de minutos entre ${LOCK_MINUTES.min} y ${LOCK_MINUTES.max}.` };
  }
  const before = await getLockMinutes();
  await saveLockMinutes(minutes);
  await audit({ action: "settings.login_lock", actorId: admin.userId, detail: { from: before, to: minutes } });
  revalidatePath("/admin/seguridad");
  return { ok: `Guardado: la espera ahora es de ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.` };
}

// --- Correo de bienvenida ---------------------------------------------------------

/** Envía (o reenvía) la bienvenida con contraseña temporal a una persona que aún no ha entrado. */
export async function sendWelcomeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  if (!mailConfigured()) return { error: "El correo no está configurado en el archivo .env del servidor." };
  const r = await sendWelcome(str(fd, "userId", 40), admin.userId);
  if (!r.ok) return { error: `No se pudo enviar: ${r.error}` };
  return done("Correo de bienvenida enviado.");
}

/** Envía la bienvenida a todos los que aún no la han recibido (opcionalmente de una empresa). Corre en segundo plano. */
export async function sendWelcomeAllAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  if (!mailConfigured()) return { error: "El correo no está configurado en el archivo .env del servidor." };
  if (fd.get("confirm") !== "on") return { error: "Marque la casilla para confirmar el envío." };
  if (welcomeBatchRunning()) return { error: "Ya hay un envío en curso. Espere el aviso de que terminó." };
  const companyId = str(fd, "companyId", 40);
  const users = await db.user.findMany({
    where: { ...welcomePendingWhere, role: "USUARIO", ...(companyId ? { memberships: { some: { companyId } } } : {}) },
    select: { id: true },
    orderBy: { name: "asc" },
  });
  if (users.length === 0) return { error: "No hay personas pendientes de recibir la bienvenida." };
  after(() => sendWelcomeBatch(users.map((u) => u.id), admin.userId));
  const minutes = Math.ceil(users.length / 25);
  return done(`Enviando ${users.length} correo(s) de bienvenida. Tardará unos ${minutes} minuto(s); le llegará un aviso al terminar.`);
}
