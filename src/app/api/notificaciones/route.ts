import { db } from "@/lib/db";
import { getActiveSession } from "@/lib/auth/dal";

// Cantidad de avisos sin leer y el más reciente (para la campana).
export async function GET() {
  const s = await getActiveSession();
  if (!s || s.user.mustChangePassword) return Response.json({ unread: 0 }, { status: 401 });
  const [unread, latest] = await Promise.all([
    db.notification.count({ where: { userId: s.user.id, readAt: null } }),
    db.notification.findFirst({ where: { userId: s.user.id, readAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
  ]);
  return Response.json({ unread, latest }, { headers: { "Cache-Control": "private, no-store" } });
}
