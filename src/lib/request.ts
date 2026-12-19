import "server-only";
import { headers } from "next/headers";

/**
 * IP del cliente. Sin proxy inverso de confianza, X-Forwarded-For lo puede
 * falsificar el propio cliente, así que solo se usa con TRUST_PROXY=true.
 * Devuelve null si no se puede saber con certeza.
 */
export async function clientIp(): Promise<string | null> {
  if (process.env.TRUST_PROXY !== "true") return null;
  const h = await headers();
  const xff = h.get("x-forwarded-for");
  // El proxy de confianza añade la IP real al final de la lista.
  const ip = xff?.split(",").pop()?.trim() || h.get("x-real-ip");
  return ip ? ip.slice(0, 64) : null;
}

export async function userAgent(): Promise<string | null> {
  const ua = (await headers()).get("user-agent");
  return ua ? ua.slice(0, 300) : null;
}
