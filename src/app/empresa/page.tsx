import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser, ROLE_LABEL } from "@/lib/auth/dal";
import { logoutAction, selectCompanyAction } from "@/lib/auth/actions";
import { AuthShell, Button } from "@/components/ui";

export const metadata = { title: "Elegir empresa · Helpdesk IT" };

export default async function SelectCompanyPage() {
  const s = await requireUser();
  const memberships = await db.membership.findMany({
    where: { userId: s.userId, company: { active: true } },
    include: { company: { select: { id: true, name: true } } },
    orderBy: { company: { name: "asc" } },
  });

  return (
    <AuthShell title="Elija la empresa" subtitle={`Hola, ${s.user.name}.`}>
      {memberships.length === 0 ? (
        <p className="text-sm text-slate-700">
          Su cuenta no está asignada a ninguna empresa activa. Contacte al administrador.
          {s.user.isPlatformAdmin && (
            <>
              {" "}Como administrador de la plataforma puede{" "}
              <Link href="/admin/empresas" className="text-blue-700 hover:underline">crear o gestionar empresas</Link>.
            </>
          )}
        </p>
      ) : (
        <ul className="space-y-2">
          {memberships.map((m) => (
            <li key={m.companyId}>
              <form action={selectCompanyAction}>
                <input type="hidden" name="companyId" value={m.companyId} />
                <button
                  type="submit"
                  className={`flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left hover:bg-slate-50 ${
                    m.companyId === s.activeCompanyId ? "border-blue-600" : "border-slate-200"
                  }`}
                >
                  <span className="font-medium">{m.company.name}</span>
                  <span className="text-xs text-slate-500">{ROLE_LABEL[m.role]}</span>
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
