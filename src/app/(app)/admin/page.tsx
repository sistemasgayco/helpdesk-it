import Link from "next/link";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { getLockMinutes } from "@/lib/auth/rate-limit";
import { Card } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { sendTestEmailAction } from "@/lib/notify/actions";
import { mailMethod } from "@/lib/notify/mail";

export const metadata = { title: "Administración · Helpdesk IT" };

export default async function AdminHome() {
  await requireAdmin();
  const method = mailMethod();
  const [companies, users, staff, pendingMfa, groups, lockMinutes] = await Promise.all([
    db.company.count({ where: { active: true } }),
    db.user.count({ where: { active: true, role: "USUARIO" } }),
    db.user.count({ where: { active: true, role: { in: ["TECNICO", "ADMINISTRADOR"] } } }),
    db.user.count({ where: { active: true, mfaEnabled: false } }),
    db.techGroup.count({ where: { active: true } }),
    getLockMinutes(),
  ]);
  const cards = [
    { href: "/admin/empresas", title: "Empresas", text: "Crear, editar, activar o desactivar empresas.", stat: `${companies} activas` },
    { href: "/admin/usuarios", title: "Usuarios y roles", text: "Crear usuarios, asignar rol y empresas, restablecer acceso, desactivar o eliminar cuentas.", stat: `${users} usuarios · ${staff} de TI` },
    { href: "/admin/grupos", title: "Grupos de técnicos", text: "Equipos de TI que reciben automáticamente los tickets de cada categoría.", stat: `${groups} grupos activos` },
    { href: "/admin/categorias", title: "Categorías y ANS", text: "Categorías, subcategorías y tiempo de solución de cada una.", stat: "Comunes a todas las empresas" },
    { href: "/admin/horario", title: "Horario de atención", text: "Días, horas y festivos que cuentan para el ANS.", stat: "Hora de Colombia" },
    { href: "/admin/seguridad", title: "Seguridad de acceso", text: "Tiempo de espera tras varios intentos fallidos de inicio de sesión.", stat: `Espera de ${lockMinutes} min` },
    { href: "/admin/auditoria", title: "Auditoría", text: "Inicios de sesión, bloqueos y cambios administrativos.", stat: pendingMfa ? `${pendingMfa} sin MFA configurado` : "Todos con MFA" },
  ];
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Administración</h1>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.href} href={c.href}>
            <Card className="h-full transition hover:border-blue-400">
              <h2 className="font-semibold text-blue-700">{c.title}</h2>
              <p className="mt-2 text-sm text-slate-600">{c.text}</p>
              <p className="mt-3 text-xs font-medium text-slate-500">{c.stat}</p>
            </Card>
          </Link>
        ))}
      </div>
      <Card>
        <h2 className="font-semibold">Correo de avisos</h2>
        <p className="mt-1 text-sm text-slate-600">
          {method ? <>Activo: {method}.</> : <>Sin configurar: los avisos solo aparecen en la campana. Configure SMTP en el archivo <code>.env</code> del servidor.</>}
        </p>
        {method && (
          <ActionForm action={sendTestEmailAction} className="mt-3 space-y-3">
            <SubmitButton variant="secondary">Enviarme un correo de prueba</SubmitButton>
          </ActionForm>
        )}
      </Card>
    </div>
  );
}
