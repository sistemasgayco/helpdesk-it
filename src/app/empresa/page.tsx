import { redirect } from "next/navigation";
import { accessibleCompanies, requireUser } from "@/lib/auth/dal";
import { logoutAction, selectCompanyAction } from "@/lib/auth/actions";
import { AuthShell, Button } from "@/components/ui";

export const metadata = { title: "Elegir empresa · Helpdesk IT" };

export default async function SelectCompanyPage() {
  const s = await requireUser();
  // El personal de TI trabaja con todas las empresas a la vez.
  if (s.user.role !== "USUARIO") redirect("/panel");
  const companies = await accessibleCompanies(s.user);

  return (
    <AuthShell
      title="Elija la empresa"
      subtitle={`Hola, ${s.user.name}.`}
    >
      {companies.length === 0 ? (
        <p className="text-sm text-slate-700">
          Su cuenta no está asignada a ninguna empresa activa. Contacte al administrador.
        </p>
      ) : (
        <ul className="space-y-2">
          {companies.map((c) => (
            <li key={c.id}>
              <form action={selectCompanyAction}>
                <input type="hidden" name="companyId" value={c.id} />
                <button
                  type="submit"
                  className={`flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left hover:bg-slate-50 ${
                    c.id === s.activeCompanyId ? "border-blue-600" : "border-slate-200"
                  }`}
                >
                  <span className="font-medium">{c.name}</span>
                  {c.id === s.activeCompanyId && <span className="text-xs text-blue-700">actual</span>}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <form action={logoutAction} className="mt-5 text-center">
        <Button type="submit" variant="ghost">Cerrar sesión</Button>
      </form>
    </AuthShell>
  );
}
