import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getActiveSession, isStaff } from "@/lib/auth/dal";
import { findVisiblePurchase } from "@/lib/purchases/access";
import { readStoredFile } from "@/lib/files";

// Descarga de archivos adjuntos. Solo para quien puede ver la compra.
// Respuesta 404 tanto si no existe como si no hay permiso.
const INLINE = new Set(["application/pdf", "image/png", "image/jpeg"]);

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/archivos/[id]">) {
  const s = await getActiveSession();
  if (!s || s.user.mustChangePassword) return new Response("No autorizado", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[a-z0-9]{20,40}$/.test(id)) return new Response("No encontrado", { status: 404 });

  const file = await db.attachment.findUnique({ where: { id } });
  // Facturas de elementos del inventario: solo TI. Soportes de compras: quien pueda ver la compra.
  const allowed = file?.assetId
    ? isStaff(s.user.role)
    : !!file?.purchaseRequestId && !!(await findVisiblePurchase(s.user, file.purchaseRequestId));
  if (!file || !allowed) {
    return new Response("No encontrado", { status: 404 });
  }
  let data: Buffer;
  try {
    data = await readStoredFile(file.storageKey);
  } catch {
    return new Response("Archivo no disponible", { status: 410 });
  }
  const disposition = INLINE.has(file.mimeType) ? "inline" : "attachment";
  const ascii = file.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Length": String(data.length),
      "Content-Disposition": `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // Las imágenes se muestran aisladas (sin scripts). El visor de PDF del
      // navegador no funciona en modo sandbox, así que a los PDF no se aplica.
      ...(file.mimeType.startsWith("image/") ? { "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" } : {}),
    },
  });
}
