import Link from "next/link";
import { db } from "@/lib/db";
import { isStaff, requireCompany, requireUser, ROLE_LABEL } from "@/lib/auth/dal";
import { visibleTicketsWhere } from "@/lib/tickets/access";
import { OPEN_STATUSES } from "@/lib/tickets/labels";
import { Alert, Card } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";

export const metadata = { title: "Panel · Helpdesk IT" };

export default async function PanelPage(props: PageProps<"/panel">) {
  const s = await requireUser();
  const staff = isStaff(s.user.role);
  // El personal de TI no necesita elegir empresa: trabaja con todas a la vez.
  const ctx = staff ? null : await requireCompany();
  const user = s.user;
  const sp = await props.searchParams;
  const base = visibleTicketsWhere(user);
  const open: Prisma.TicketWhereInput = { ...base, status: { in: OPEN_STATUSES } };
  const count = (w: Prisma.TicketWhereInput) => db.ticket.count({ where: { AND: [w] } });

  const stats = staff
    ? [
        { label: "Sin asignar", value: await count({ ...open, assigneeId: null }), href: "/tickets?asignacion=sin" },
        { label: "Asignados a mí", value: await count({ ...open, assigneeId: user.id }), href: "/tickets?asignacion=mios" },
        { label: "ANS vencidos", value: await count({ ...base, status: { in: ["ABIERTO", "EN_PROGRESO"] }, slaDueAt: { lt: new Date() } }), href: "/tickets?ans=vencidos" },
        { label: "Abiertos en total", value: await count(open), href: "/tickets" },
      ]
    : [
        { label: "Mis tickets abiertos", value: await count({ ...open, companyId: ctx!.company.id }), href: "/tickets" },
        { label: "Esperan mi respuesta", value: await count({ ...base, companyId: ctx!.company.id, status: "EN_ESPERA" }), href: "/tickets?estado=EN_ESPERA" },
        { label: "Resueltos por confirmar", value: await count({ ...base, companyId: ctx!.company.id, status: "RESUELTO" }), href: "/tickets?estado=RESUELTO" },
      ];

  return (
    <div className="space-y-6">
      {sp["sin-permiso"] && <Alert>No tiene permiso para ver esa sección con su rol.</Alert>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Hola, {user.name}</h1>
          <p className="mt-1 text-slate-600">
            {staff ? (
              <>Rol <strong>{ROLE_LABEL[user.role]}</strong>: ve los tickets de todas las empresas.</>
            ) : (
              <>Está trabajando en <strong>{ctx!.company.name}</strong> con el rol <strong>{ROLE_LABEL[user.role]}</strong>.</>
            )}
          </p>
        </div>
        <Link href="/tickets/nuevo" className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">Nuevo ticket</Link>
      </div>
      <div className={`grid gap-4 sm:grid-cols-2 ${staff ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        {stats.map((s) => (
          <Link key={s.label} href={s.href}>
            <Card className="h-full transition hover:border-blue-400">
              <p className="text-3xl font-bold text-slate-900">{s.value}</p>
              <p className="mt-1 text-sm text-slate-600">{s.label}</p>
            </Card>
          </Link>
        ))}
      </div>
      <p className="text-xs text-slate-500">Inventario tecnológico y aprobación de compras se agregan en las siguientes etapas.</p>
    </div>
  );
}
