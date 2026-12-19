import { db } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { createCompanyAction, toggleCompanyAction } from "@/lib/admin/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field } from "@/components/ui";

export const metadata = { title: "Empresas · Helpdesk IT" };

export default async function CompaniesPage() {
  await requirePlatformAdmin();
  const companies = await db.company.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { memberships: true } } },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Empresas</h1>
        <p className="text-slate-600">Solo el administrador de la plataforma ve esta sección.</p>
      </div>
      <Card>
        <h2 className="mb-4 font-semibold">Nueva empresa</h2>
        <ActionForm action={createCompanyAction} className="grid gap-4 md:grid-cols-3 md:items-end">
          <Field label="Nombre" name="name" required maxLength={120} />
          <Field label="NIT (opcional)" name="taxId" maxLength={30} />
          <SubmitButton>Crear empresa</SubmitButton>
        </ActionForm>
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Empresa</th>
              <th className="px-4 py-3">NIT</th>
              <th className="px-4 py-3">Usuarios</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {companies.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-medium">{c.name}</td>
                <td className="px-4 py-3 text-slate-600">{c.taxId ?? "—"}</td>
                <td className="px-4 py-3">{c._count.memberships}</td>
                <td className="px-4 py-3"><Badge>{c.active ? "Activa" : "Inactiva"}</Badge></td>
                <td className="px-4 py-3">
                  <ActionForm action={toggleCompanyAction} className="space-y-2">
                    <input type="hidden" name="companyId" value={c.id} />
                    <SubmitButton variant={c.active ? "danger" : "secondary"}>{c.active ? "Desactivar" : "Activar"}</SubmitButton>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
