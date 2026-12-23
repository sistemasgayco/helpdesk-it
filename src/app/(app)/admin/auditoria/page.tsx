import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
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
  "user.added": "Agregó empresa al usuario",
  "user.role_changed": "Cambió rol",
  "user.removed": "Quitó empresa al usuario",
  "user.password_reset": "Restableció contraseña",
  "user.mfa_reset": "Restableció MFA",
  "user.deactivated": "Desactivó cuenta",
  "user.activated": "Activó cuenta",
  "user.unlocked": "Quitó el bloqueo por intentos",
  "user.updated": "Editó datos del usuario",
  "user.deleted": "Eliminó usuario",
  "user.restored": "Volvió a crear a un usuario eliminado",
  "category.created": "Creó categoría de tickets",
  "category.deleted": "Borró categoría de tickets",
  "category.updated": "Editó categoría de tickets",
  "settings.business_hours": "Cambió el horario de atención",
  "settings.login_lock": "Cambió la espera por intentos fallidos",
  "admin.created_cli": "Administrador creado por consola",
  "admin.promoted_cli": "Administrador promovido por consola",
};

export default async function AuditPage() {
  await requireAdmin();
  const logs = await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 300 });
  const companyNames = new Map(
    (await db.company.findMany({ select: { id: true, name: true } })).map((c) => [c.id, c.name]),
  );
  const ids = [...new Set(logs.flatMap((l) => [l.actorId, l.targetId]).filter((x): x is string => !!x))];
  const users = new Map(
    (await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
  );

  // Los usuarios borrados por completo ya no están en la tabla: su nombre quedó en la auditoría.
  const missing = ids.filter((id) => !users.has(id));
  if (missing.length) {
    const gone = await db.auditLog.findMany({ where: { action: "user.deleted", targetId: { in: missing } }, select: { targetId: true, detail: true } });
    for (const g of gone) {
      const name = (g.detail as { name?: string } | null)?.name;
      if (g.targetId && name) users.set(g.targetId, name);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Auditoría de seguridad</h1>
        <p className="text-slate-600">Últimos 300 eventos de toda la plataforma.</p>
      </div>
      <Card className="overflow-x-auto p-0 sm:p-0">
        <table className="rtable w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Fecha</th>
              <th className="px-4 py-3">Quién</th>
              <th className="px-4 py-3">Evento</th>
              <th className="px-4 py-3">Sobre</th>
              <th className="px-4 py-3">Empresa</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {logs.map((l) => (
              <tr key={l.id}>
                <td data-label="Fecha" className="whitespace-nowrap px-4 py-2 text-slate-600">{fmt.format(l.createdAt)}</td>
                <td data-label="Quién" className="px-4 py-2">{l.actorId ? users.get(l.actorId) ?? "—" : "—"}</td>
                <td data-label="Evento" className="px-4 py-2">{LABELS[l.action] ?? l.action}</td>
                <td data-label="Sobre" className="px-4 py-2 text-slate-600">{l.targetId ? users.get(l.targetId) ?? "—" : ""}</td>
                <td data-label="Empresa" className="px-4 py-2 text-slate-600">{l.companyId ? companyNames.get(l.companyId) ?? "—" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
