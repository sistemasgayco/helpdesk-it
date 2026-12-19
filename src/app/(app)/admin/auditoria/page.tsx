import { db } from "@/lib/db";
import { requireRole } from "@/lib/auth/dal";
import { Card } from "@/components/ui";

export const metadata = { title: "Auditoría · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "medium", timeZone: "America/Bogota" });

const LABELS: Record<string, string> = {
  "login.ok": "Inicio de sesión",
  "login.fail": "Contraseña incorrecta",
  "login.blocked": "Bloqueado por intentos",
  "mfa.ok": "Segundo factor correcto",
  "mfa.fail": "Segundo factor incorrecto",
  "mfa.recovery_used": "Usó código de recuperación",
  "mfa.enabled": "Activó MFA",
  "mfa.recovery_regenerated": "Generó códigos de recuperación",
  logout: "Cerró sesión",
  "sessions.revoked": "Cerró otras sesiones",
  "password.changed": "Cambió su contraseña",
  "company.selected": "Entró a la empresa",
  "company.created": "Creó la empresa",
  "company.updated": "Modificó la empresa",
  "user.created": "Creó usuario",
  "user.added": "Agregó usuario existente",
  "user.role_changed": "Cambió rol",
  "user.removed": "Quitó usuario",
  "user.password_reset": "Restableció contraseña",
  "user.mfa_reset": "Restableció MFA",
};

export default async function AuditPage() {
  const ctx = await requireRole("ADMINISTRADOR");
  const memberIds = (await db.membership.findMany({ where: { companyId: ctx.company.id }, select: { userId: true } })).map((m) => m.userId);
  // Eventos de esta empresa, más los eventos de cuenta (sin empresa) de sus miembros.
  const logs = await db.auditLog.findMany({
    where: { OR: [{ companyId: ctx.company.id }, { companyId: null, actorId: { in: memberIds } }] },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const ids = [...new Set(logs.flatMap((l) => [l.actorId, l.targetId]).filter((x): x is string => !!x))];
  const users = new Map(
    (await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Auditoría de seguridad</h1>
        <p className="text-slate-600">Últimos 200 eventos de {ctx.company.name}.</p>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Fecha</th>
              <th className="px-4 py-3">Quién</th>
              <th className="px-4 py-3">Evento</th>
              <th className="px-4 py-3">Sobre</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap px-4 py-2 text-slate-600">{fmt.format(l.createdAt)}</td>
                <td className="px-4 py-2">{l.actorId ? users.get(l.actorId) ?? "—" : "—"}</td>
                <td className="px-4 py-2">{LABELS[l.action] ?? l.action}</td>
                <td className="px-4 py-2 text-slate-600">{l.targetId ? users.get(l.targetId) ?? "—" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
