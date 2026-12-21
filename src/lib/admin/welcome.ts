import "server-only";
// Correo de bienvenida: genera una contraseña temporal y la envía a la persona.
// La contraseña nunca se guarda en claro ni pasa por la cola de avisos.
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { generateTempPassword, hashPassword } from "@/lib/auth/password";
import { revokeUserSessions } from "@/lib/auth/session";
import { appUrl, emailHtml, sendMail } from "@/lib/notify/mail";
import { notify } from "@/lib/notify/notify";

/** Quiénes pueden recibir la bienvenida: activos que nunca han entrado. */
export const welcomePendingWhere = { active: true, lastLoginAt: null, welcomeSentAt: null } as const;

function welcomeText(name: string, documentNumber: string, temp: string) {
  return [
    `Hola, ${name}.`,
    "",
    "Ya tiene acceso a la mesa de ayuda de TI, donde puede reportar fallas y hacer solicitudes sobre su equipo y sus programas.",
    "",
    `Dirección: ${appUrl("/login")}`,
    `Usuario: ${documentNumber} (su número de documento)`,
    `Contraseña temporal: ${temp}`,
    "",
    "Al entrar por primera vez:",
    "1. El sistema le pedirá cambiar la contraseña temporal por una propia.",
    "2. Le pedirá activar la verificación en dos pasos: instale en su celular Microsoft Authenticator o Google Authenticator y escanee el código que aparece en pantalla.",
    "",
    "Si tiene problemas para entrar, comuníquese con el área de Sistemas.",
  ].join("\n");
}

/** Envía la bienvenida a una persona. Si el correo falla, no deja ninguna contraseña activa. */
export async function sendWelcome(userId: string, actorId: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, documentNumber: true, active: true, lastLoginAt: true, passwordHash: true } });
  if (!u || !u.active) return { ok: false, error: "Usuario no encontrado o inactivo." };
  if (u.lastLoginAt) return { ok: false, error: `${u.name} ya entró al sistema: si olvidó la contraseña, use «Restablecer contraseña».` };
  const temp = generateTempPassword();
  await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(temp), mustChangePassword: true } });
  try {
    await sendMail(u.email, "Su acceso a Helpdesk IT", emailHtml("Bienvenido a Helpdesk IT", welcomeText(u.name, u.documentNumber, temp), "/login", "Este correo contiene una contraseña temporal: no lo reenvíe."));
  } catch (e) {
    await db.user.update({ where: { id: u.id }, data: { passwordHash: u.passwordHash } });
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  await db.user.update({ where: { id: u.id }, data: { welcomeSentAt: new Date() } });
  await revokeUserSessions(u.id);
  await audit({ action: "user.welcome", actorId, targetId: u.id });
  return { ok: true };
}

let running = false;

/** Envía la bienvenida a varias personas, una por una (el SMTP limita a 25 por minuto). Avisa al final a quien la pidió. */
export async function sendWelcomeBatch(userIds: string[], actorId: string) {
  if (running) return;
  running = true;
  const failed: string[] = [];
  let sent = 0;
  try {
    for (const id of userIds) {
      const r = await sendWelcome(id, actorId);
      if (r.ok) sent++;
      else {
        const u = await db.user.findUnique({ where: { id }, select: { name: true, email: true } });
        failed.push(`${u?.name ?? id} <${u?.email ?? "?"}>: ${r.error}`);
      }
    }
  } finally {
    running = false;
  }
  await audit({ action: "user.welcome", actorId, detail: { batch: userIds.length, sent, failed: failed.length } });
  await notify([actorId], {
    title: `Correos de bienvenida: ${sent} enviado(s)${failed.length ? `, ${failed.length} con error` : ""}`,
    body: failed.length ? failed.slice(0, 15).join("\n") : "Todos los correos se enviaron.",
    link: "/admin/usuarios",
  });
}

export const welcomeBatchRunning = () => running;
