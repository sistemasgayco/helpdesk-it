// Hash de contraseñas con Argon2id (node:crypto) en formato PHC estándar.
// No importa "server-only" para poder usarse también desde scripts de consola.
import { argon2, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

// Parámetros recomendados por OWASP para Argon2id (64 MiB, 3 pasadas).
const PARAMS = { memory: 65536, passes: 3, parallelism: 1, tagLength: 32 };

function argon2id(message: string, nonce: Buffer, p: typeof PARAMS): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2("argon2id", { message, nonce, ...p }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await argon2id(password, salt, PARAMS);
  return `$argon2id$v=19$m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w-]+)\$([\w-]+)$/.exec(stored);
  if (!m) return false;
  const expected = Buffer.from(m[5], "base64url");
  const actual = await argon2id(password, Buffer.from(m[4], "base64url"), {
    memory: Number(m[1]),
    passes: Number(m[2]),
    parallelism: Number(m[3]),
    tagLength: expected.length,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Hash fijo para gastar el mismo tiempo cuando el usuario no existe
// (evita descubrir qué correos están registrados midiendo tiempos).
let dummyHash: Promise<string> | undefined;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(password, await dummyHash);
}

const COMMON = [
  "password", "contraseña", "contrasena", "123456", "qwerty", "admin", "welcome",
  "bienvenido", "letmein", "iloveyou", "colombia", "soporte", "helpdesk",
];

/**
 * Normaliza un número de documento (cédula, CE, pasaporte): quita puntos,
 * espacios y guiones y pasa a mayúsculas. Devuelve null si no es válido.
 */
export function normalizeDocument(input: string): string | null {
  const doc = input.trim().toUpperCase().replace(/[\s.\-]/g, "");
  return /^[A-Z0-9]{4,20}$/.test(doc) ? doc : null;
}

/** Devuelve un mensaje de error, o null si la contraseña cumple la política. */
export function passwordPolicyError(password: string, email?: string, documentNumber?: string): string | null {
  if (password.length < 12) return "La contraseña debe tener al menos 12 caracteres.";
  if (password.length > 128) return "La contraseña no puede superar 128 caracteres.";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (classes < 3) return "Use al menos tres de estos: minúsculas, mayúsculas, números y símbolos.";
  const lower = password.toLowerCase();
  const local = email?.toLowerCase().split("@")[0] ?? "";
  if (local.length >= 4 && lower.includes(local)) return "La contraseña no puede contener su usuario de correo.";
  if (documentNumber && lower.includes(documentNumber.toLowerCase())) return "La contraseña no puede contener su número de documento.";
  if (COMMON.some((w) => lower.includes(w))) return "La contraseña es demasiado común o predecible.";
  if (/(.)\1{3,}/.test(password)) return "La contraseña no puede repetir el mismo carácter tantas veces.";
  return null;
}

/** Contraseña temporal fuerte (sin caracteres ambiguos). */
export function generateTempPassword(): string {
  const sets = ["abcdefghjkmnpqrstuvwxyz", "ABCDEFGHJKMNPQRSTUVWXYZ", "23456789", "#$%&*+-=?@"];
  const all = sets.join("");
  const chars = sets.map((s) => s[randomInt(s.length)]);
  while (chars.length < 16) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
