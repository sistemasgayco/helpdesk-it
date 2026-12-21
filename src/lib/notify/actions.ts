"use server";
import { refresh, revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth/dal";
import { emailHtml, mailConfigured, sendMail } from "./mail";
import type { FormState } from "@/lib/auth/actions";

export async function markAllReadAction() {
  const s = await requireUser();
  await db.notification.updateMany({ where: { userId: s.user.id, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/", "layout");
  refresh();
}

export async function setEmailPreferenceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const on = fd.get("emailNotifications") === "on";
  await db.user.update({ where: { id: s.user.id }, data: { emailNotifications: on } });
  // Los correos pendientes de quien los desactiva ya no se envían.
  if (!on) await db.notification.updateMany({ where: { userId: s.user.id, emailStatus: "PENDIENTE" }, data: { emailStatus: "NO_APLICA" } });
  revalidatePath("/cuenta");
  return { ok: on ? "Recibirá los avisos también por correo." : "Ya no recibirá avisos por correo (seguirán apareciendo en la campana)." };
}

/** Administración: envía un correo de prueba al correo del administrador. */
export async function sendTestEmailAction(): Promise<FormState> {
  const admin = await requireAdmin();
  if (!mailConfigured()) return { error: "El correo no está configurado en el archivo .env del servidor." };
  const me = await db.user.findUnique({ where: { id: admin.userId }, select: { email: true } });
  if (!me) return { error: "Usuario no encontrado." };
  try {
    await sendMail(me.email, "Prueba de correo · Helpdesk IT", emailHtml("Prueba de correo", "Si recibe este mensaje, los avisos por correo del Helpdesk funcionan.", "/notificaciones"));
    return { ok: `Correo de prueba enviado a ${me.email}. Revise la bandeja de entrada (y el correo no deseado).` };
  } catch (e) {
    return { error: `No se pudo enviar: ${e instanceof Error ? e.message : String(e)}` };
  }
}
