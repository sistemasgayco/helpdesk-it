import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { createCategoryAction, deleteCategoryAction } from "@/lib/admin/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Categorías de tickets · Helpdesk IT" };

const SUGGESTED = ["Hardware", "Software", "Red e internet", "Correo", "Impresoras", "Accesos y contraseñas", "Telefonía"];

export default async function CategoriesPage() {
  await requireAdmin();
  const companies = await db.company.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
    include: { categories: { orderBy: { name: "asc" }, include: { _count: { select: { tickets: true } } } } },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Categorías de tickets</h1>
        <p className="text-slate-600">Cada empresa tiene sus propias categorías. Ideas: {SUGGESTED.join(", ")}.</p>
      </div>
      <Card>
        <ActionForm action={createCategoryAction} className="grid gap-4 md:grid-cols-3 md:items-end">
          <Select label="Empresa" name="companyId">
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Field label="Nueva categoría" name="name" required maxLength={80} />
          <SubmitButton>Agregar</SubmitButton>
        </ActionForm>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        {companies.map((c) => (
          <Card key={c.id}>
            <h2 className="font-semibold">{c.name}</h2>
            {c.categories.length === 0 && <p className="mt-2 text-sm text-slate-500">Sin categorías.</p>}
            <ul className="mt-3 divide-y text-sm">
              {c.categories.map((cat) => (
                <li key={cat.id} className="py-2">
                  <ActionForm action={deleteCategoryAction} className="flex items-center justify-between gap-2">
                    <input type="hidden" name="categoryId" value={cat.id} />
                    <span>{cat.name} <span className="text-xs text-slate-400">({cat._count.tickets} tickets)</span></span>
                    {cat._count.tickets === 0 && <button type="submit" className="text-xs text-red-700 hover:underline">borrar</button>}
                  </ActionForm>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
