import "server-only";
// Avisos para las personas: quedan en la campana de la app y, si el correo de
// Microsoft 365 está configurado y la persona lo quiere, se envían también por
// correo. Los correos salen de una cola en la base de datos (tabla Notification),
// así que si Microsoft falla o el servidor se reinicia se reintentan después.
import { after } from "next/server";
import { db } from "@/lib/db";
import { emailHtml, mailConfigured, sendMail } from "./mail";

export type Notice = { title: string; body?: string | null; link?: string | null };

const MAX_TRIES = 5;

/**
 * Crea un aviso para cada destinatario (sin repetir y sin incluir a quien hizo
 * el cambio). Nunca lanza error: un aviso fallido no debe deshacer la acción.
 */
export async function notify(userIds: (string | null | undefined)[], notice: Notice, actorId?: string | null) {
  try {
    const ids = [...new Set(userIds.filter((id): id is string => !!id && id !== actorId))];
    if (ids.length === 0) return;
    const users = await db.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true, emailNotifications: true } });
    const mail = mailConfigured();
    await db.notification.createMany({
      data: users.map((u) => ({
        userId: u.id,
        title: notice.title.slice(0, 200),
        body: notice.body?.slice(0, 1000) ?? null,
        link: notice.link ?? null,
        emailStatus: mail && u.emailNotifications ? ("PENDIENTE" as const) : ("NO_APLICA" as const),
      })),
    });
    if (mail) {
      try {
        after(() => processEmailQueue());
      } catch {
        // Fuera de una petición (scripts): el proceso periódico lo enviará.
      }
    }
  } catch (e) {
    console.error("[avisos] no se pudo crear el aviso:", e);
  }
}

let running = false;

/** Envía los correos pendientes. Lo llaman las acciones y un temporizador cada minuto. */
export async function processEmailQueue() {
  if (running || !mailConfigured()) return;
  running = true;
  try {
    for (;;) {
      const batch = await db.notification.findMany({
        where: { emailStatus: "PENDIENTE", emailTries: { lt: MAX_TRIES }, createdAt: { gt: new Date(Date.now() - 2 * 24 * 3600_000) } },
        orderBy: { createdAt: "asc" },
        take: 20,
        include: { user: { select: { email: true, active: true, emailNotifications: true } } },
      });
      // Reintentos con espera creciente: 1, 2, 4, 8 minutos.
      const due = batch.filter((n) => n.emailTries === 0 || Date.now() - (n.emailedAt?.getTime() ?? 0) > 2 ** (n.emailTries - 1) * 60_000);
      if (due.length === 0) break;
      for (const n of due) {
        if (!n.user.active || !n.user.emailNotifications) {
          await db.notification.update({ where: { id: n.id }, data: { emailStatus: "NO_APLICA" } });
          continue;
        }
        try {
          await sendMail(n.user.email, n.title, emailHtml(n.title, n.body, n.link));
          await db.notification.update({ where: { id: n.id }, data: { emailStatus: "ENVIADO", emailedAt: new Date(), emailTries: { increment: 1 }, emailError: null } });
        } catch (e) {
          const tries = n.emailTries + 1;
          await db.notification.update({
            where: { id: n.id },
            // emailedAt guarda la hora del último intento para calcular la espera.
            data: { emailTries: tries, emailedAt: new Date(), emailError: String(e instanceof Error ? e.message : e).slice(0, 500), emailStatus: tries >= MAX_TRIES ? "FALLIDO" : "PENDIENTE" },
          });
          console.error("[avisos] correo no enviado:", e instanceof Error ? e.message : e);
        }
      }
      if (batch.length < 20) break;
    }
  } finally {
    running = false;
  }
}

// --- Destinatarios ---------------------------------------------------------------

/** Personas que siguen un ticket: solicitante, responsable y observadores. Para notas internas, solo TI. */
export async function ticketAudience(ticketId: string, opts: { staffOnly?: boolean } = {}) {
  const t = await db.ticket.findUnique({
    where: { id: ticketId },
    select: {
      requester: { select: { id: true, role: true } },
      assignee: { select: { id: true, role: true } },
      watchers: { select: { user: { select: { id: true, role: true } } } },
    },
  });
  if (!t) return [];
  const people = [t.requester, t.assignee, ...t.watchers.map((w) => w.user)].filter((u): u is { id: string; role: "USUARIO" | "TECNICO" | "ADMINISTRADOR" } => !!u);
  return people.filter((u) => !opts.staffOnly || u.role !== "USUARIO").map((u) => u.id);
}

/** Quién debe decidir en Gerencia una compra de esa empresa (no el solicitante ni quien ya aprobó como director). */
export async function purchaseApprovers(companyId: string, exclude: (string | null)[]) {
  const users = await db.user.findMany({
    where: {
      active: true,
      canApprovePurchases: true,
      id: { notIn: exclude.filter((x): x is string => !!x) },
      OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId } } }],
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

export async function staffIds() {
  return (await db.user.findMany({ where: { active: true, role: { in: ["TECNICO", "ADMINISTRADOR"] } }, select: { id: true } })).map((u) => u.id);
}
