import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { clientIp, userAgent } from "@/lib/request";
import { randomToken, sha256Hex } from "./crypto";
import type { SessionStage } from "@/generated/prisma/client";

export const SESSION_COOKIE = "hd_session";
const PENDING_TTL_MS = 10 * 60 * 1000; // 10 min para completar el segundo factor
const ACTIVE_TTL_MS = 12 * 60 * 60 * 1000; // duración máxima de una sesión
const IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000; // cierre por inactividad
const TOUCH_EVERY_MS = 5 * 60 * 1000;

function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: Math.floor(maxAgeMs / 1000),
  };
}

/** Crea una sesión nueva y pone la cookie. Solo en Server Actions. */
export async function createSession(userId: string, stage: SessionStage, extra?: { activeCompanyId?: string | null; recoveryCodesEnc?: string | null }) {
  const token = randomToken();
  const ttl = stage === "ACTIVE" ? ACTIVE_TTL_MS : PENDING_TTL_MS;
  await db.session.create({
    data: {
      id: sha256Hex(token),
      userId,
      stage,
      activeCompanyId: extra?.activeCompanyId ?? null,
      recoveryCodesEnc: extra?.recoveryCodesEnc ?? null,
      ip: await clientIp(),
      userAgent: await userAgent(),
      expiresAt: new Date(Date.now() + ttl),
    },
  });
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(ttl));
}

export async function destroyCurrentSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { id: sha256Hex(token) } });
  jar.delete(SESSION_COOKIE);
}

/** Cierra todas las sesiones del usuario (menos, opcionalmente, una). */
export async function revokeUserSessions(userId: string, exceptSessionId?: string) {
  await db.session.deleteMany({ where: { userId, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) } });
}

const sessionInclude = {
  user: {
    select: {
      id: true,
      email: true,
      documentNumber: true,
      name: true,
      active: true,
      role: true,
      mustChangePassword: true,
      mfaEnabled: true,
      jobTitle: true,
      canApprovePurchases: true,
    },
  },
} as const;

/**
 * Sesión del request actual (cualquier etapa), validada contra la base de datos.
 * Se memoriza por request con React cache().
 */
export const getRawSession = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const session = await db.session.findUnique({ where: { id: sha256Hex(token) }, include: sessionInclude });
  if (!session) return null;

  const now = Date.now();
  const idle = session.stage === "ACTIVE" && now - session.lastSeenAt.getTime() > IDLE_TIMEOUT_MS;
  if (session.expiresAt.getTime() <= now || idle || !session.user.active) {
    await db.session.deleteMany({ where: { id: session.id } });
    return null;
  }
  if (session.stage === "ACTIVE" && now - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } });
  }
  return session;
});

export type RawSession = NonNullable<Awaited<ReturnType<typeof getRawSession>>>;
