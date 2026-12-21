import "server-only";
// Normaliza firmas y logos con sharp: valida que sea una imagen real, quita los
// metadatos, vuelve transparente el fondo blanco (firmas escaneadas o en foto),
// recorta los bordes vacíos y limita el tamaño.
import sharp from "sharp";
import { createHash } from "node:crypto";

const MAX_INPUT = 5 * 1024 * 1024;

async function whiteToAlpha(buf: Buffer) {
  const { data, info } = await sharp(buf, { limitInputPixels: 25e6 }).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const min = Math.min(data[i], data[i + 1], data[i + 2]);
    if (min > 225) data[i + 3] = 0; // fondo claro → transparente
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
}

/** Firma lista para guardar, o un error para mostrar. */
export async function normalizeSignature(buf: Buffer): Promise<{ png: Buffer } | { error: string }> {
  if (buf.length === 0) return { error: "Dibuje su firma o suba una imagen." };
  if (buf.length > MAX_INPUT) return { error: "La imagen supera los 5 MB." };
  try {
    const img = await whiteToAlpha(buf);
    const trimmed = await img.png().toBuffer().then((b) => sharp(b).trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true }));
    if (trimmed.info.width < 40 || trimmed.info.height < 12) return { error: "La firma está vacía o es demasiado pequeña." };
    const png = await sharp(trimmed.data).resize({ width: 600, height: 200, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
    return { png };
  } catch {
    return { error: "El archivo no es una imagen válida (PNG o JPG)." };
  }
}

/** Logo de la empresa para el encabezado de los formatos. */
export async function normalizeLogo(buf: Buffer): Promise<{ png: Buffer } | { error: string }> {
  if (buf.length === 0) return { error: "Elija una imagen." };
  if (buf.length > MAX_INPUT) return { error: "La imagen supera los 5 MB." };
  try {
    const png = await sharp(buf, { limitInputPixels: 25e6 }).rotate().resize({ width: 480, height: 200, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
    return { png };
  } catch {
    return { error: "El archivo no es una imagen válida (PNG o JPG)." };
  }
}

export const pngDataUrl = (png: Uint8Array | null | undefined) => (png ? `data:image/png;base64,${Buffer.from(png).toString("base64")}` : null);

/** JSON con las claves en orden, para que la huella no cambie al leerlo de la base. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** Huella SHA-256 del contenido del documento (lo que firman TI y la persona). */
export function contentHash(doc: { type: string; number: number; companyId: string; assetId: string; personId: string | null; data: unknown }) {
  return createHash("sha256").update(canonical({ type: doc.type, number: doc.number, companyId: doc.companyId, assetId: doc.assetId, personId: doc.personId, data: doc.data })).digest("hex");
}
