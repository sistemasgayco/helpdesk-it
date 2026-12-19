import "server-only";
import { db } from "@/lib/db";
import type { AttemptKind } from "@/generated/prisma/client";

export const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_KEY = 5; // fallos por cuenta en la ventana
const MAX_PER_IP = 30; // fallos por IP en la ventana (solo con proxy de confianza)

/** true si la cuenta (o la IP) superó el número de fallos permitidos. */
export async function isRateLimited(kind: AttemptKind, key: string, ip: string | null): Promise<boolean> {
  const since = new Date(Date.now() - WINDOW_MS);
  const [byKey, byIp] = await Promise.all([
    db.loginAttempt.count({ where: { kind, key, success: false, createdAt: { gte: since } } }),
    ip ? db.loginAttempt.count({ where: { ip, success: false, createdAt: { gte: since } } }) : 0,
  ]);
  return byKey >= MAX_PER_KEY || byIp >= MAX_PER_IP;
}

export async function recordAttempt(kind: AttemptKind, key: string, ip: string | null, success: boolean) {
  await db.loginAttempt.create({ data: { kind, key, ip, success } });
  if (success) {
    // Un acceso correcto limpia los fallos previos de esa cuenta.
    await db.loginAttempt.deleteMany({ where: { kind, key, success: false } });
  }
}

/** Limpieza oportunista de registros viejos. */
export async function pruneAuthTables() {
  const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  await Promise.all([
    db.loginAttempt.deleteMany({ where: { createdAt: { lt: old } } }),
    db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
  ]);
}
