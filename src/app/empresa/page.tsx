import Link from "next/link";
import { accessibleCompanies, requireUser, ROLE_LABEL } from "@/lib/auth/dal";
import { logoutAction, selectCompanyAction } from "@/lib/auth/actions";
import { AuthShell, Button } from "@/components/ui";

export const metadata = { title: "Elegir empresa · Helpdesk IT" };

export default async function SelectCompanyPage() {
  const s = await requireUser();
  const companies = await accessibleCompanies(s.user);
  const staff = s.user.role !== "USUARIO";

  return (
    <AuthShell
      title="Elija la empresa"
      subtitle={`Hola, ${s.user.name}. Rol: ${ROLE_LABEL[s.user.role]}${staff ? " (acceso a todas las empresas)" : ""}.`}
    >
      {companies.length === 0 ? (
        <p className="text-sm text-slate-700">
          {staff ? "Todavía no hay empresas activas." : "Su cuenta no está asignada a ninguna empresa activa. Contacte al administrador."}
          {s.user.role === "ADMINISTRADOR" && (
            <>
              {" "}Como administrador puede{" "}
              <Link href="/admin/empresas" className="text-blue-700 hover:underline">crear o gestionar empresas</Link>.
            </>
          )}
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
