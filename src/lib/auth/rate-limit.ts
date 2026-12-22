import "server-only";
import { db } from "@/lib/db";
import type { AttemptKind, Prisma } from "@/generated/prisma/client";

const SETTING_KEY = "loginLock";
export const LOCK_MINUTES = { default: 15, min: 1, max: 1440 };
export const MAX_PER_KEY = 5; // fallos por cuenta dentro del tiempo de espera
const MAX_PER_IP = 30; // fallos por IP dentro del tiempo de espera (solo con proxy de confianza)

/** Minutos de espera tras demasiados fallos (lo cambia el administrador en /admin/seguridad). */
export async function getLockMinutes(): Promise<number> {
  const row = await db.setting.findUnique({ where: { key: SETTING_KEY } });
  const n = (row?.value as { minutes?: unknown } | undefined)?.minutes;
  return typeof n === "number" && Number.isInteger(n) && n >= LOCK_MINUTES.min && n <= LOCK_MINUTES.max ? n : LOCK_MINUTES.default;
}

export async function saveLockMinutes(minutes: number) {
  await db.setting.upsert({ where: { key: SETTING_KEY }, create: { key: SETTING_KEY, value: { minutes } }, update: { value: { minutes } } });
}

/** Fin del bloqueo: el tiempo de espera cuenta desde el último fallo. 0 si no hay bloqueo. */
async function blockedUntil(where: Prisma.LoginAttemptWhereInput, max: number, windowMs: number): Promise<number> {
  const last = await db.loginAttempt.findFirst({
    where: { ...where, success: false, createdAt: { gte: new Date(Date.now() - windowMs) } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!last) return 0;
  const since = new Date(last.createdAt.getTime() - windowMs);
  const fails = await db.loginAttempt.count({ where: { ...where, success: false, createdAt: { gte: since } } });
  return fails >= max ? last.createdAt.getTime() + windowMs : 0;
}

/** Minutos que faltan para volver a intentar si la cuenta (o la IP) superó los fallos permitidos; 0 si puede intentar. */
export async function minutesBlocked(kind: AttemptKind, key: string, ip: string | null): Promise<number> {
  const windowMs = (await getLockMinutes()) * 60_000;
  const [byKey, byIp] = await Promise.all([
    blockedUntil({ kind, key }, MAX_PER_KEY, windowMs),
    ip ? blockedUntil({ ip }, MAX_PER_IP, windowMs) : 0,
  ]);
  return Math.max(0, Math.ceil((Math.max(byKey, byIp) - Date.now()) / 60_000));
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
