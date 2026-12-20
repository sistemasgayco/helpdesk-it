import Link from "next/link";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { createCategoryAction, deleteCategoryAction, updateCategoryAction } from "@/lib/admin/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Categorías y ANS · Helpdesk IT" };

type Cat = { id: string; name: string; slaHours: number | null; active: boolean; groupId: string | null; requiresAsset: boolean; _count: { tickets: number } };
type Group = { id: string; name: string };

function GroupSelect({ groups, defaultValue, inheritLabel }: { groups: Group[]; defaultValue?: string | null; inheritLabel: string }) {
  return (
    <Select label="Grupo que atiende" name="groupId" defaultValue={defaultValue ?? ""}>
      <option value="">{inheritLabel}</option>
      {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
    </Select>
  );
}

function EditForm({ c, inherited, isParent, groups, parentGroup }: { c: Cat; inherited?: number | null; isParent: boolean; groups: Group[]; parentGroup?: string }) {
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-blue-700">Editar</summary>
      <ActionForm action={updateCategoryAction} className="mt-2 grid gap-2 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
        <input type="hidden" name="categoryId" value={c.id} />
        <Field label="Nombre" name="name" defaultValue={c.name} required maxLength={80} />
        <Field
          label="ANS (horas)"
          name="slaHours"
          type="number"
          min={1}
          max={2000}
          defaultValue={c.slaHours ?? ""}
          required={isParent}
          placeholder={inherited ? `${inherited} (hereda)` : ""}
        />
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={c.active} className="size-4" /> Activa
        </label>
        <div className="sm:col-span-2">
          <GroupSelect groups={groups} defaultValue={c.groupId} inheritLabel={isParent ? "Sin grupo (asignación manual)" : `Igual que la categoría${parentGroup ? ` (${parentGroup})` : ""}`} />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="requiresAsset" defaultChecked={c.requiresAsset} className="size-4" /> Pedir elemento
        </label>
        <div className="sm:col-span-3 flex flex-wrap gap-2">
          <SubmitButton variant="secondary">Guardar</SubmitButton>
        </div>
      </ActionForm>
      {c._count.tickets === 0 && (
        <ActionForm action={deleteCategoryAction} className="mt-2">
          <input type="hidden" name="categoryId" value={c.id} />
          <button type="submit" className="text-xs text-red-700 hover:underline">Borrar</button>
        </ActionForm>
      )}
    </details>
  );
}

export default async function CategoriesPage() {
  await requireAdmin();
  const groups = await db.techGroup.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const categories = await db.ticketCategory.findMany({
    where: { parentId: null },
    orderBy: { name: "asc" },
    include: {
      _count: { select: { tickets: true } },
      children: { orderBy: { name: "asc" }, include: { _count: { select: { tickets: true } } } },
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Categorías, subcategorías y ANS</h1>
        <p className="text-slate-600">
          Son comunes a todas las empresas. El ANS es el tiempo máximo de solución en <strong>horas hábiles</strong> (según el{" "}
          <Link href="/admin/horario" className="text-blue-700 hover:underline">horario de atención</Link>). Una subcategoría sin ANS ni grupo propio hereda los de su categoría. El{" "}
          <Link href="/admin/grupos" className="text-blue-700 hover:underline">grupo de técnicos</Link> recibe los tickets automáticamente.
          «Pedir elemento» obliga a escoger el equipo afectado al crear el ticket.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">Nueva categoría</h2>
          <ActionForm action={createCategoryAction} className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
            <Field label="Nombre" name="name" required maxLength={80} />
            <Field label="ANS (horas)" name="slaHours" type="number" min={1} max={2000} required />
            <SubmitButton>Crear</SubmitButton>
            <div className="sm:col-span-2"><GroupSelect groups={groups} inheritLabel="Sin grupo (asignación manual)" /></div>
            <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="requiresAsset" className="size-4" /> Pedir elemento</label>
          </ActionForm>
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">Nueva subcategoría</h2>
          <ActionForm action={createCategoryAction} className="grid gap-3 sm:grid-cols-2 sm:items-end">
            <Select label="Categoría" name="parentId" required defaultValue="">
              <option value="" disabled>Elija</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Field label="Nombre" name="name" required maxLength={80} />
            <Field label="ANS (horas, opcional)" name="slaHours" type="number" min={1} max={2000} placeholder="Hereda" />
            <GroupSelect groups={groups} inheritLabel="Igual que la categoría" />
            <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="requiresAsset" className="size-4" /> Pedir elemento</label>
            <SubmitButton>Crear</SubmitButton>
          </ActionForm>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {categories.map((c) => (
          <Card key={c.id} className={c.active ? "" : "opacity-60"}>
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-semibold">{c.name}</h2>
              <div className="flex gap-1">
                <Badge>ANS {c.slaHours} h</Badge>
                <Badge>{c.groupId ? `Grupo: ${groupName.get(c.groupId) ?? "inactivo"}` : "Sin grupo"}</Badge>
                {!c.active && <Badge>Inactiva</Badge>}
              </div>
            </div>
            <EditForm c={c} isParent groups={groups} />
            <ul className="mt-3 divide-y text-sm">
              {c.children.map((s) => (
                <li key={s.id} className={`py-2 ${s.active ? "" : "opacity-60"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span>{s.name} <span className="text-xs text-slate-400">({s._count.tickets} tickets)</span></span>
                    <span className="whitespace-nowrap text-xs text-slate-600">
                      {s.slaHours ? `${s.slaHours} h` : `${c.slaHours} h (hereda)`}
                      {s.groupId && ` · ${groupName.get(s.groupId) ?? "grupo inactivo"}`}
                      {(s.requiresAsset || c.requiresAsset) && " · pide elemento"}
                      {!s.active && " · inactiva"}
                    </span>
                  </div>
                  <EditForm c={s} inherited={c.slaHours} isParent={false} groups={groups} parentGroup={c.groupId ? groupName.get(c.groupId) : undefined} />
                </li>
              ))}
              {c.children.length === 0 && <li className="py-2 text-slate-500">Sin subcategorías.</li>}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
