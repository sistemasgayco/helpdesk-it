import "server-only";
// Archivos subidos (cotizaciones, facturas). Se guardan fuera de /public con un
// nombre aleatorio y solo se entregan por /api/archivos/[id], que revisa permisos.
// El tipo se decide por el contenido real del archivo, no por su extensión.
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 5;
export const ACCEPT = ".pdf,.png,.jpg,.jpeg,.xlsx,.docx";

// Carpeta storage/uploads dentro del proyecto (excluida de git y de las copias públicas).
const UPLOAD_DIR = path.join(process.cwd(), "storage", "uploads");
const fileOf = (storageKey: string) => path.join(process.cwd(), "storage", "uploads", storageKey);

function sniff(buf: Buffer, name: string): string | null {
  const ext = path.extname(name).toLowerCase();
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  // Excel y Word modernos son archivos ZIP.
  if (buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    if (ext === ".xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    if (ext === ".docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  return null;
}

/** Nombre de archivo seguro para mostrar (sin rutas ni caracteres de control). */
function cleanName(name: string) {
  const base = path.basename(name.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "_").trim();
  return (base || "archivo").slice(0, 150);
}

export type StoredFile = { storageKey: string; mimeType: string; size: number; fileName: string };

/** Archivos del formulario que realmente traen contenido. */
export function filesFrom(fd: FormData, field: string): File[] {
  return fd.getAll(field).filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f && f.size > 0);
}

/** Valida todos los archivos antes de guardar ninguno. */
export async function validateFiles(files: File[]): Promise<{ error: string } | { ok: { file: File; buf: Buffer; mimeType: string }[] }> {
  if (files.length > MAX_FILES) return { error: `Máximo ${MAX_FILES} archivos a la vez.` };
  const out = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) return { error: `«${cleanName(file.name)}» supera los 10 MB.` };
    const buf = Buffer.from(await file.arrayBuffer());
    const mimeType = sniff(buf, file.name);
    if (!mimeType) return { error: `«${cleanName(file.name)}» no es un PDF, imagen (PNG/JPG), Excel o Word válido.` };
    out.push({ file, buf, mimeType });
  }
  return { ok: out };
}

export async function storeFiles(valid: { file: File; buf: Buffer; mimeType: string }[]): Promise<StoredFile[]> {
  await mkdir(UPLOAD_DIR, { recursive: true, mode: 0o700 });
  const stored: StoredFile[] = [];
  for (const { file, buf, mimeType } of valid) {
    const storageKey = randomUUID();
    await writeFile(fileOf(storageKey), buf, { mode: 0o600, flag: "wx" });
    stored.push({ storageKey, mimeType, size: buf.length, fileName: cleanName(file.name) });
  }
  return stored;
}

/** Borra archivos ya escritos si la operación en la base de datos falla. */
export async function discardFiles(files: StoredFile[]) {
  await Promise.all(files.map((f) => unlink(fileOf(f.storageKey)).catch(() => {})));
}

export async function readStoredFile(storageKey: string) {
  if (!/^[0-9a-f-]{36}$/.test(storageKey)) throw new Error("clave no válida");
  return readFile(fileOf(storageKey));
}
