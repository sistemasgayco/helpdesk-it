import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { createAreaAction, updateAreaAction } from "@/lib/ocs/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Áreas · Helpdesk IT" };

export default async function AreasPage() {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/panel?sin-permiso=1");
  const companies = await db.company.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
    select: {
      id: true, name: true,
      areas: { orderBy: { name: "asc" }, select: { id: true, name: true, keywords: true, active: true, _count: { select: { assets: true, users: true } } } },
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <Link href="/inventario" className="text-sm text-blue-700 hover:underline">← Inventario</Link>
        <h1 className="mt-2 text-2xl font-bold">Áreas</h1>
        <p className="text-slate-600">Áreas de cada empresa. Sirven para ubicar los equipos y para sugerir a quién pertenece un equipo nuevo de OCS según su TAG o descripción. Las palabras clave son otras formas en que el área aparece en OCS (por ejemplo «THUMANO» para Talento Humano).</p>
      </div>
      <Card>
        <h2 className="mb-3 font-semibold">Nueva área</h2>
        <ActionForm action={createAreaAction} className="grid gap-3 md:grid-cols-[16rem_1fr_1fr_auto] md:items-end">
          <Select label="Empresa" name="companyId" required defaultValue="">
            <option value="" disabled>Elija…</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Field label="Nombre" name="name" required maxLength={80} placeholder="Ej.: Contabilidad" />
          <Field label="Palabras clave (opcional)" name="keywords" maxLength={500} placeholder="Ej.: contable, contador" />
          <SubmitButton>Crear área</SubmitButton>
        </ActionForm>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        {companies.map((c) => (
          <Card key={c.id}>
            <h2 className="font-semibold">{c.name}</h2>
            {c.areas.length === 0 && <p className="mt-2 text-sm text-slate-500">Sin áreas.</p>}
            <ul className="mt-2 divide-y text-sm">
              {c.areas.map((a) => (
                <li key={a.id} className={`py-2 ${a.active ? "" : "opacity-60"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{a.name} {!a.active && <Badge>Inactiva</Badge>}</span>
                    <span className="text-xs text-slate-500">{a._count.assets} elementos · {a._count.users} personas</span>
                  </div>
                  {a.keywords && <p className="text-xs text-slate-500">También: {a.keywords}</p>}
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-blue-700">Editar</summary>
                    <ActionForm action={updateAreaAction} className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="areaId" value={a.id} />
                      <div className="w-56"><Field label="Nombre" name="name" defaultValue={a.name} required maxLength={80} /></div>
                      <div className="w-72"><Field label="Palabras clave" name="keywords" defaultValue={a.keywords ?? ""} maxLength={500} /></div>
                      <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="active" defaultChecked={a.active} className="size-4" /> Activa</label>
                      <SubmitButton variant="secondary">Guardar</SubmitButton>
                    </ActionForm>
                  </details>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
