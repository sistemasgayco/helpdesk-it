import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getActiveSession } from "@/lib/auth/dal";

// Marca el aviso como leído y lleva a la página del ticket o compra.
export async function GET(req: NextRequest, ctx: RouteContext<"/api/notificaciones/[id]/abrir">) {
  const s = await getActiveSession();
  if (!s) return Response.redirect(new URL("/login", req.url), 303);
  const { id } = await ctx.params;
  const n = /^[a-z0-9]{20,40}$/.test(id) ? await db.notification.findFirst({ where: { id, userId: s.user.id } }) : null;
  if (n && !n.readAt) await db.notification.update({ where: { id: n.id }, data: { readAt: new Date() } });
  // Solo rutas internas (evita redirecciones a otros sitios).
  const to = n?.link && /^\/(?!\/)[\w\-/?=&%.]*$/.test(n.link) ? n.link : "/notificaciones";
  return Response.redirect(new URL(to, req.url), 303);
}
