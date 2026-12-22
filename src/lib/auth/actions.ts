"use server";
// Server Actions del flujo de inicio de sesión. Cada acción valida por sí
// misma la sesión: nunca confía en lo que mande el formulario.
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { clientIp } from "@/lib/request";
import { decrypt, encrypt } from "./crypto";
import { burnPasswordCheck, hashPassword, normalizeDocument, passwordPolicyError, verifyPassword } from "./password";
import { getLockMinutes, minutesBlocked, pruneAuthTables, recordAttempt } from "./rate-limit";
import { createSession, destroyCurrentSession, getRawSession, revokeUserSessions } from "./session";
import { generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode, verifyTotp } from "./totp";
import { accessibleCompanies, canAccessCompany, requireUser } from "./dal";

export type FormState = { error?: string; ok?: string } | undefined;

const GENERIC_LOGIN_ERROR = "Número de documento o contraseña incorrectos.";
const blockedError = (minutes: number) =>
  `Demasiados intentos fallidos. Espere ${minutes} ${minutes === 1 ? "minuto" : "minutos"} e inténtelo de nuevo.`;
const MAX_MFA_FAILURES_PER_SESSION = 5;

function str(fd: FormData, name: string, max = 200): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.slice(0, max) : "";
}

/** Empresa por defecto: la única a la que tiene acceso, si es una sola. */
async function defaultCompanyId(userId: string): Promise<string | null> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, role: true } });
  const companies = await accessibleCompanies(user);
  return companies.length === 1 ? companies[0].id : null;
}

async function finishLogin(pendingSessionId: string, userId: string, recoveryCodes?: string[]) {
  await db.session.deleteMany({ where: { id: pendingSessionId } });
  await createSession(userId, "ACTIVE", {
    activeCompanyId: await defaultCompanyId(userId),
    recoveryCodesEnc: recoveryCodes ? encrypt(JSON.stringify(recoveryCodes)) : null,
  });
  await db.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  await audit({ action: "login.ok", actorId: userId });
}

// --- Paso 1: correo y contraseña --------------------------------------------

export async function loginAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const doc = normalizeDocument(str(fd, "document", 40));
  const password = str(fd, "password", 129);
  if (!doc || !password || password.length > 128) return { error: GENERIC_LOGIN_ERROR };

  const ip = await clientIp();
  const wait = await minutesBlocked("PASSWORD", doc, ip);
  if (wait > 0) {
    await audit({ action: "login.blocked", detail: { document: doc } });
    return { error: blockedError(wait) };
  }

  const user = await db.user.findUnique({
    where: { documentNumber: doc },
    select: { id: true, active: true, passwordHash: true, mfaEnabled: true },
  });

  const valid = user?.passwordHash ? await verifyPassword(password, user.passwordHash) : (await burnPasswordCheck(password), false);
  if (!user || !valid || !user.active) {
    await recordAttempt("PASSWORD", doc, ip, false);
    await audit({ action: "login.fail", actorId: user?.id, detail: { document: doc } });
    return { error: GENERIC_LOGIN_ERROR };
  }

  await recordAttempt("PASSWORD", doc, ip, true);
  void pruneAuthTables().catch(() => undefined);

  await destroyCurrentSession();
  await createSession(user.id, "PENDING_MFA");
  redirect(user.mfaEnabled ? "/login/mfa" : "/login/mfa/configurar");
}

// --- Paso 2a: verificar segundo factor ---------------------------------------

export async function verifyMfaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await getRawSession();
  if (!s || s.stage !== "PENDING_MFA" || !s.user.mfaEnabled) redirect("/login");

  const ip = await clientIp();
  const wait = await minutesBlocked("MFA", s.userId, ip);
  if (wait > 0) {
    await db.session.deleteMany({ where: { id: s.id } });
    await audit({ action: "login.blocked", actorId: s.userId, detail: { factor: "mfa" } });
    return { error: blockedError(wait) };
  }

  const input = str(fd, "code", 40).trim();
  let ok = false;
  let usedRecovery = false;

  if (/^\d{6}$/.test(input.replace(/\s/g, ""))) {
    const user = await db.user.findUnique({ where: { id: s.userId }, select: { mfaSecretEnc: true } });
    const step = user?.mfaSecretEnc ? verifyTotp(decrypt(user.mfaSecretEnc), input.replace(/\s/g, "")) : null;
    if (step !== null) {
      // Actualización condicional: un mismo código no puede usarse dos veces.
      const { count } = await db.user.updateMany({
        where: { id: s.userId, OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: step } }] },
        data: { mfaLastUsedStep: step },
      });
      ok = count === 1;
    }
  } else if (normalizeRecoveryCode(input).length === 10) {
    const { count } = await db.mfaRecoveryCode.updateMany({
      where: { userId: s.userId, codeHash: hashRecoveryCode(input), usedAt: null },
      data: { usedAt: new Date() },
    });
    ok = usedRecovery = count === 1;
  }

  if (!ok) {
    await recordAttempt("MFA", s.userId, ip, false);
    await audit({ action: "mfa.fail", actorId: s.userId });
    const updated = await db.session.update({ where: { id: s.id }, data: { mfaFailures: { increment: 1 } } });
    if (updated.mfaFailures >= MAX_MFA_FAILURES_PER_SESSION) {
      await destroyCurrentSession();
      return { error: blockedError((await minutesBlocked("MFA", s.userId, ip)) || (await getLockMinutes())) };
    }
    return { error: "Código incorrecto o ya utilizado." };
  }

  await recordAttempt("MFA", s.userId, ip, true);
  await audit({ action: usedRecovery ? "mfa.recovery_used" : "mfa.ok", actorId: s.userId });
  await finishLogin(s.id, s.userId);
  redirect("/panel");
}

// --- Paso 2b: primer enrolamiento de MFA -------------------------------------

export async function setupMfaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await getRawSession();
  if (!s || s.stage !== "PENDING_MFA" || s.user.mfaEnabled || !s.mfaPendingSecretEnc) redirect("/login");

  const code = str(fd, "code", 20).replace(/\s/g, "");
  const secretEnc = s.mfaPendingSecretEnc;
  const step = verifyTotp(decrypt(secretEnc), code);
  if (step === null) {
    const updated = await db.session.update({ where: { id: s.id }, data: { mfaFailures: { increment: 1 } } });
    if (updated.mfaFailures >= MAX_MFA_FAILURES_PER_SESSION) {
      await destroyCurrentSession();
      return { error: "Demasiados códigos incorrectos. Vuelva a iniciar sesión." };
    }
    return { error: "El código no coincide. Revise que la hora del teléfono esté bien y pruebe con el código actual." };
  }

  const codes = generateRecoveryCodes();
  await db.$transaction([
    db.user.update({
      where: { id: s.userId },
      data: { mfaEnabled: true, mfaSecretEnc: secretEnc, mfaLastUsedStep: step },
    }),
    db.mfaRecoveryCode.deleteMany({ where: { userId: s.userId } }),
    db.mfaRecoveryCode.createMany({ data: codes.map((c) => ({ userId: s.userId, codeHash: hashRecoveryCode(c) })) }),
  ]);
  await audit({ action: "mfa.enabled", actorId: s.userId });
  // Los códigos se muestran una sola vez; en la base solo queda su HMAC.
  await finishLogin(s.id, s.userId, codes);
  redirect("/codigos-recuperacion");
}

// --- Cerrar sesión -----------------------------------------------------------

export async function logoutAction() {
  const s = await getRawSession();
  await destroyCurrentSession();
  if (s) await audit({ action: "logout", actorId: s.userId });
  redirect("/login");
}

// --- Empresa activa ----------------------------------------------------------

export async function selectCompanyAction(fd: FormData) {
  const s = await requireUser();
  const companyId = str(fd, "companyId", 40);
  if (!(await canAccessCompany(s.user, companyId))) redirect("/empresa");
  await db.session.update({ where: { id: s.id }, data: { activeCompanyId: companyId } });
  await audit({ action: "company.selected", actorId: s.userId, companyId });
  redirect("/panel");
}

// --- Cuenta: contraseña, códigos de recuperación y sesiones ------------------

export async function changePasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser({ allowMustChangePassword: true });
  const current = str(fd, "current", 129);
  const next = str(fd, "next", 129);
  const confirm = str(fd, "confirm", 129);

  const user = await db.user.findUnique({ where: { id: s.userId }, select: { passwordHash: true, email: true, documentNumber: true } });
  if (!user?.passwordHash || !(await verifyPassword(current, user.passwordHash))) {
    return { error: "La contraseña actual no es correcta." };
  }
  if (next !== confirm) return { error: "La nueva contraseña y su confirmación no coinciden." };
  if (next === current) return { error: "La nueva contraseña debe ser distinta de la actual." };
  const policy = passwordPolicyError(next, user.email, user.documentNumber);
  if (policy) return { error: policy };

  await db.user.update({
    where: { id: s.userId },
    data: { passwordHash: await hashPassword(next), mustChangePassword: false, passwordChangedAt: new Date() },
  });
  // Cerrar las demás sesiones abiertas con la contraseña anterior.
  await revokeUserSessions(s.userId, s.id);
  await audit({ action: "password.changed", actorId: s.userId });
  if (s.user.mustChangePassword) redirect("/panel");
  return { ok: "Contraseña actualizada. Se cerraron sus otras sesiones." };
}

export async function regenerateRecoveryCodesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const code = str(fd, "code", 20).replace(/\s/g, "");
  const user = await db.user.findUnique({ where: { id: s.userId }, select: { mfaSecretEnc: true } });
  const step = user?.mfaSecretEnc ? verifyTotp(decrypt(user.mfaSecretEnc), code) : null;
  const fresh =
    step !== null &&
    (
      await db.user.updateMany({
        where: { id: s.userId, OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: step } }] },
        data: { mfaLastUsedStep: step },
      })
    ).count === 1;
  if (!fresh) return { error: "Código incorrecto o ya utilizado." };

  const codes = generateRecoveryCodes();
  await db.$transaction([
    db.mfaRecoveryCode.deleteMany({ where: { userId: s.userId } }),
    db.mfaRecoveryCode.createMany({ data: codes.map((c) => ({ userId: s.userId, codeHash: hashRecoveryCode(c) })) }),
  ]);
  await db.session.update({ where: { id: s.id }, data: { recoveryCodesEnc: encrypt(JSON.stringify(codes)) } });
  await audit({ action: "mfa.recovery_regenerated", actorId: s.userId });
  redirect("/codigos-recuperacion");
}

export async function ackRecoveryCodesAction() {
  const s = await requireUser({ allowMustChangePassword: true });
  await db.session.update({ where: { id: s.id }, data: { recoveryCodesEnc: null } });
  redirect("/panel");
}

export async function revokeOtherSessionsAction() {
  const s = await requireUser();
  await revokeUserSessions(s.userId, s.id);
  await audit({ action: "sessions.revoked", actorId: s.userId });
  redirect("/cuenta?sesiones=1");
}
