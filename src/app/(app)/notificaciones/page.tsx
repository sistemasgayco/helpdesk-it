import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/dal";
import { markAllReadAction } from "@/lib/notify/actions";
import { Card } from "@/components/ui";
import { MarkAllReadButton } from "@/components/notification-bell";

export const metadata = { title: "Avisos · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });

export default async function NotificationsPage() {
  const s = await requireUser();
  const list = await db.notification.findMany({ where: { userId: s.user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  const unread = list.filter((n) => !n.readAt).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Avisos</h1>
          <p className="text-slate-600">{unread ? `Tiene ${unread} sin leer.` : "Está al día."} Las novedades de sus tickets y compras aparecen aquí.</p>
        </div>
        {unread > 0 && (
          <MarkAllReadButton action={markAllReadAction} />
        )}
      </div>
      <Card className="p-0 sm:p-0">
        {list.length === 0 ? (
          <p className="p-6 text-sm text-slate-600">Aún no tiene avisos.</p>
        ) : (
          <ul className="divide-y">
            {list.map((n) => (
              <li key={n.id}>
                <a href={`/api/notificaciones/${n.id}/abrir`} className={`block px-4 py-3 hover:bg-slate-50 ${n.readAt ? "" : "bg-blue-50/60"}`}>
                  <div className="flex items-start gap-3">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-blue-600"}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className={`break-words ${n.readAt ? "text-slate-700" : "font-semibold text-slate-900"}`}>{n.title}</p>
                      {n.body && <p className="mt-0.5 whitespace-pre-line break-words text-sm text-slate-600">{n.body}</p>}
                      <p className="mt-1 text-xs text-slate-400">{fmt.format(n.createdAt)}</p>
                    </div>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-sm text-slate-500">¿Quiere recibirlos también por correo? Configúrelo en <Link href="/cuenta" className="text-blue-700 hover:underline">Mi cuenta</Link>.</p>
    </div>
  );
}
