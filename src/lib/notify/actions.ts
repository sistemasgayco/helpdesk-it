"use server";
import { refresh, revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/dal";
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
