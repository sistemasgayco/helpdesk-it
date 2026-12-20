import Link from "next/link";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { addGroupMemberAction, createGroupAction, removeGroupMemberAction, updateGroupAction } from "@/lib/admin/groups";
import { OPEN_STATUSES } from "@/lib/tickets/labels";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Grupos de técnicos · Helpdesk IT" };

export default async function GroupsPage() {
  await requireAdmin();
  const [groups, staff, loads] = await Promise.all([
    db.techGroup.findMany({
      orderBy: { name: "asc" },
      include: {
        members: { include: { user: { select: { id: true, name: true, active: true } } }, orderBy: { user: { name: "asc" } } },
        categories: { select: { id: true, name: true, parent: { select: { name: true } } }, orderBy: { name: "asc" } },
      },
    }),
    db.user.findMany({ where: { active: true, role: { in: ["TECNICO", "ADMINISTRADOR"] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.ticket.groupBy({ by: ["assigneeId"], where: { status: { in: OPEN_STATUSES }, assigneeId: { not: null } }, _count: { _all: true } }),
  ]);
  const load = new Map(loads.map((l) => [l.assigneeId, l._count._all]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Grupos de técnicos</h1>
        <p className="text-slate-600">
          Asigne un grupo a cada categoría en <Link href="/admin/categorias" className="text-blue-700 hover:underline">Categorías y ANS</Link>.
          Al crear un ticket se asigna solo al técnico del grupo con <strong>menos tickets abiertos</strong>. Una subcategoría sin grupo usa el de su categoría.
        </p>
      </div>

      <Card>
        <h2 className="mb-3 font-semibold">Nuevo grupo</h2>
        <ActionForm action={createGroupAction} className="grid gap-3 md:grid-cols-[1fr_2fr_auto] md:items-end">
          <Field label="Nombre" name="name" required maxLength={80} placeholder="Ej.: Soporte en sitio" />
          <Field label="Descripción (opcional)" name="description" maxLength={300} />
          <SubmitButton>Crear grupo</SubmitButton>
        </ActionForm>
      </Card>

      {groups.length === 0 && <p className="text-sm text-slate-500">Aún no hay grupos.</p>}
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {groups.map((g) => {
          const candidates = staff.filter((s) => !g.members.some((m) => m.userId === s.id));
          return (
            <Card key={g.id} className={g.active ? "" : "opacity-60"}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{g.name}</h2>
                  {g.description && <p className="text-sm text-slate-600">{g.description}</p>}
                </div>
                {!g.active && <Badge>Inactivo</Badge>}
              </div>

              <h3 className="mt-4 text-xs font-medium uppercase text-slate-500">Técnicos ({g.members.length})</h3>
              {g.members.length === 0 && <p className="mt-1 text-sm text-red-700">Sin técnicos: los tickets quedarán sin asignar.</p>}
              <ul className="mt-1 divide-y text-sm">
                {g.members.map((m) => (
                  <li key={m.userId} className="py-1.5">
                    <ActionForm action={removeGroupMemberAction} className="flex items-center justify-between gap-2">
                      <input type="hidden" name="groupId" value={g.id} />
                      <input type="hidden" name="userId" value={m.userId} />
                      <span>
                        {m.user.name}
                        {!m.user.active && " (inactivo)"}
                        <span className="ml-2 text-xs text-slate-500">{load.get(m.userId) ?? 0} abiertos</span>
                      </span>
                      <button type="submit" className="text-xs text-red-700 hover:underline">quitar</button>
                    </ActionForm>
                  </li>
                ))}
              </ul>
              {candidates.length > 0 && (
                <ActionForm action={addGroupMemberAction} className="mt-2 flex gap-2">
                  <input type="hidden" name="groupId" value={g.id} />
                  <div className="min-w-0 flex-1">
                    <Select name="userId" aria-label="Agregar técnico" required defaultValue="">
                      <option value="" disabled>Agregar técnico…</option>
                      {candidates.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </Select>
                  </div>
                  <SubmitButton variant="secondary">Agregar</SubmitButton>
                </ActionForm>
              )}

              <h3 className="mt-4 text-xs font-medium uppercase text-slate-500">Categorías que atiende</h3>
              <p className="mt-1 text-sm text-slate-700">
                {g.categories.length ? g.categories.map((c) => (c.parent ? `${c.parent.name} › ${c.name}` : c.name)).join(", ") : "Ninguna todavía."}
              </p>

              <details className="mt-3">
                <summary className="cursor-pointer text-xs text-blue-700">Editar grupo</summary>
                <ActionForm action={updateGroupAction} className="mt-2 space-y-2">
                  <input type="hidden" name="groupId" value={g.id} />
                  <Field label="Nombre" name="name" defaultValue={g.name} required maxLength={80} />
                  <Field label="Descripción" name="description" defaultValue={g.description ?? ""} maxLength={300} />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="active" defaultChecked={g.active} className="size-4" /> Activo
                  </label>
                  <SubmitButton variant="secondary">Guardar</SubmitButton>
                </ActionForm>
              </details>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
