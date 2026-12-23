import Link from "next/link";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { createCategoryAction, deleteCategoryAction, updateCategoryAction } from "@/lib/admin/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Categorías y ANS · Helpdesk IT" };

type Mode = "AUTOMATICO" | "MANUAL" | null;
type Cat = { id: string; name: string; slaMode: Mode; slaHours: number | null; linkUrl: string | null; linkLabel: string | null; active: boolean; groupId: string | null; requiresAsset: boolean; _count: { tickets: number } };
type Group = { id: string; name: string };

function GroupSelect({ groups, defaultValue, inheritLabel }: { groups: Group[]; defaultValue?: string | null; inheritLabel: string }) {
  return (
    <Select label="Grupo que atiende" name="groupId" defaultValue={defaultValue ?? ""}>
      <option value="">{inheritLabel}</option>
      {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
    </Select>
  );
}

/**
 * Modo del ANS y sus horas. Las horas se ocultan (solo con CSS) cuando el modo
 * elegido es manual, propio o heredado; el servidor las ignora en ese caso.
 */
function SlaFields({ mode, hours, parent }: { mode: Mode; hours?: number | null; parent?: { mode: Mode; hours: number | null } | "unknown" }) {
  const known = parent && parent !== "unknown" ? parent : null;
  const parentManual = known?.mode === "MANUAL";
  return (
    <div className="group/sla grid gap-2 sm:grid-cols-2 sm:items-end">
      <Select label="ANS" name="slaMode" defaultValue={mode ?? (parent ? "" : "AUTOMATICO")}>
        {parent && <option value="">{known ? `Igual que la categoría (${parentManual ? "manual" : "automático"})` : "Igual que la categoría"}</option>}
        <option value="AUTOMATICO">Automático (horas fijas)</option>
        <option value="MANUAL">Manual (se define en cada ticket)</option>
      </Select>
      <div className={`group-has-[option[value=MANUAL]:checked]/sla:hidden ${parentManual ? "group-has-[option[value='']:checked]/sla:hidden" : ""}`}>
        <Field
          label={parent ? "Horas (opcional)" : "Horas"}
          name="slaHours"
          type="number"
          min={1}
          max={2000}
          defaultValue={hours ?? ""}
          placeholder={parentManual ? "" : known?.hours ? `${known.hours} (hereda)` : parent ? "Hereda" : ""}
        />
      </div>
    </div>
  );
}

function LinkFields({ url, label, inherits }: { url?: string | null; label?: string | null; inherits?: boolean }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label="Enlace por llenar (opcional)" name="linkUrl" type="url" maxLength={1000} defaultValue={url ?? ""} placeholder={inherits ? "Igual que la categoría" : "https://…"} />
      <Field label="Texto del enlace" name="linkLabel" maxLength={80} defaultValue={label ?? ""} placeholder="Ej.: Formato de solicitud" />
    </div>
  );
}

function EditForm({ c, parent, isParent, groups, parentGroup }: { c: Cat; parent?: { mode: Mode; hours: number | null }; isParent: boolean; groups: Group[]; parentGroup?: string }) {
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-blue-700">Editar</summary>
      <ActionForm action={updateCategoryAction} className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end sm:[&>[role]]:col-span-full">
        <input type="hidden" name="categoryId" value={c.id} />
        <Field label="Nombre" name="name" defaultValue={c.name} required maxLength={80} />
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={c.active} className="size-4" /> Activa
        </label>
        <div className="sm:col-span-2">
          <SlaFields mode={c.slaMode} hours={c.slaHours} parent={parent} />
        </div>
        <div className="sm:col-span-2"><LinkFields url={c.linkUrl} label={c.linkLabel} inherits={!isParent} /></div>
        <div>
          <GroupSelect groups={groups} defaultValue={c.groupId} inheritLabel={isParent ? "Sin grupo (asignación manual)" : `Igual que la categoría${parentGroup ? ` (${parentGroup})` : ""}`} />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="requiresAsset" defaultChecked={c.requiresAsset} className="size-4" /> Pedir elemento
        </label>
        <div className="sm:col-span-2 flex flex-wrap gap-2">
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

function slaText(s: Cat, parent: { slaMode: Mode; slaHours: number | null }) {
  if ((s.slaMode ?? parent.slaMode) === "MANUAL") return s.slaMode ? "ANS manual" : "ANS manual (hereda)";
  return s.slaHours ? `${s.slaHours} h` : `${parent.slaHours} h (hereda)`;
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
          <Link href="/admin/horario" className="text-blue-700 hover:underline">horario de atención</Link>). Con ANS <strong>automático</strong> cada ticket toma las horas de su categoría; con ANS <strong>manual</strong> TI define el tiempo
          estimado en cada ticket, según la solicitud. Una subcategoría sin ANS ni grupo propio hereda los de su categoría. El{" "}
          <Link href="/admin/grupos" className="text-blue-700 hover:underline">grupo de técnicos</Link> recibe los tickets automáticamente.
          «Pedir elemento» obliga a escoger el equipo afectado al crear el ticket.
          Si pone un enlace, al elegir la categoría en un ticket nuevo se le indica al usuario que debe llenarlo.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">Nueva categoría</h2>
          <ActionForm action={createCategoryAction} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="Nombre" name="name" required maxLength={80} />
            <SubmitButton>Crear</SubmitButton>
            <div className="sm:col-span-2"><SlaFields mode="AUTOMATICO" /></div>
            <div className="sm:col-span-2"><LinkFields /></div>
            <GroupSelect groups={groups} inheritLabel="Sin grupo (asignación manual)" />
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
            <div className="sm:col-span-2"><SlaFields mode={null} parent="unknown" /></div>
            <div className="sm:col-span-2"><LinkFields inherits /></div>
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
              <div className="flex flex-wrap justify-end gap-1">
                <Badge>{c.slaMode === "MANUAL" ? "ANS manual" : `ANS ${c.slaHours} h`}</Badge>
                <Badge>{c.groupId ? `Grupo: ${groupName.get(c.groupId) ?? "inactivo"}` : "Sin grupo"}</Badge>
                {c.linkUrl && <Badge>Con enlace</Badge>}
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
                      {slaText(s, c)}
                      {s.groupId && ` · ${groupName.get(s.groupId) ?? "grupo inactivo"}`}
                      {(s.requiresAsset || c.requiresAsset) && " · pide elemento"}
                      {s.linkUrl && " · con enlace"}
                      {!s.active && " · inactiva"}
                    </span>
                  </div>
                  <EditForm c={s} parent={{ mode: c.slaMode, hours: c.slaHours }} isParent={false} groups={groups} parentGroup={c.groupId ? groupName.get(c.groupId) : undefined} />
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
