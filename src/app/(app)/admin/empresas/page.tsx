/* eslint-disable @next/next/no-img-element -- imágenes en data: URL (firmas y logos), no necesitan optimización */
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { createCompanyAction, toggleCompanyAction, updateCompanyAction } from "@/lib/admin/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field } from "@/components/ui";
import { setCompanyLogoAction } from "@/lib/documents/actions";
import { pngDataUrl } from "@/lib/documents/signature";

export const metadata = { title: "Empresas · Helpdesk IT" };

export default async function CompaniesPage() {
  await requireAdmin();
  const companies = await db.company.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, taxId: true, active: true, logoPng: true, _count: { select: { memberships: true } } }, // usuarios finales
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Empresas</h1>
        <p className="text-slate-600">Solo los administradores ven esta sección.</p>
      </div>
      <Card>
        <h2 className="mb-4 font-semibold">Nueva empresa</h2>
        <ActionForm action={createCompanyAction} className="grid gap-4 md:grid-cols-3 md:items-end">
          <Field label="Nombre" name="name" required maxLength={120} />
          <Field label="NIT (opcional)" name="taxId" maxLength={30} />
          <SubmitButton>Crear empresa</SubmitButton>
        </ActionForm>
      </Card>
      <Card className="overflow-x-auto p-0 sm:p-0">
        <table className="rtable w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Empresa</th>
              <th className="px-4 py-3">NIT</th>
              <th className="px-4 py-3">Usuarios finales</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {companies.map((c) => (
              <tr key={c.id}>
                <td data-label="Empresa" className="px-4 py-3">
                  <p className="font-medium">{c.name}</p>
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-blue-700">Editar</summary>
                    <ActionForm action={updateCompanyAction} className="mt-2 w-64 space-y-2">
                      <input type="hidden" name="companyId" value={c.id} />
                      <Field label="Nombre" name="name" defaultValue={c.name} required maxLength={120} />
                      <Field label="NIT" name="taxId" defaultValue={c.taxId ?? ""} maxLength={30} />
                      <SubmitButton variant="secondary">Guardar</SubmitButton>
                    </ActionForm>
                    <ActionForm action={setCompanyLogoAction} className="mt-3 w-64 space-y-2 border-t pt-3">
                      <input type="hidden" name="companyId" value={c.id} />
                      {c.logoPng && <img src={pngDataUrl(c.logoPng) ?? ""} alt={`Logo de ${c.name}`} className="max-h-12" />}
                      <label className="block text-sm">
                        <span className="text-slate-700">Logo para actas e informes (PNG o JPG)</span>
                        <input type="file" name="logo" accept=".png,.jpg,.jpeg" required className="mt-1 block w-full text-xs" />
                      </label>
                      <SubmitButton variant="secondary">Subir logo</SubmitButton>
                    </ActionForm>
                  </details>
                </td>
                <td data-label="NIT" className="px-4 py-3 text-slate-600">{c.taxId ?? "—"}</td>
                <td data-label="Usuarios finales" className="px-4 py-3">{c._count.memberships}</td>
                <td data-label="Estado" className="px-4 py-3"><Badge>{c.active ? "Activa" : "Inactiva"}</Badge></td>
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
