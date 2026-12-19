import Link from "next/link";
import { requireUser, getCompanyContext, isStaff, ROLE_LABEL } from "@/lib/auth/dal";
import { logoutAction } from "@/lib/auth/actions";
import { Button } from "@/components/ui";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const s = await requireUser();
  const ctx = await getCompanyContext();
  const isAdmin = s.user.role === "ADMINISTRADOR";
  const staff = isStaff(s.user.role);

  const nav = [
    { href: "/panel", label: "Panel", show: staff || !!ctx },
    { href: "/tickets", label: staff ? "Tickets" : "Mis tickets", show: staff || !!ctx },
    { href: "/admin", label: "Administración", show: isAdmin },
    { href: "/cuenta", label: "Mi cuenta", show: true },
  ].filter((n) => n.show);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-6 py-3">
          <Link href="/panel" className="font-bold text-blue-700">Helpdesk IT</Link>
          <nav className="flex flex-wrap gap-1 text-sm">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="rounded-md px-3 py-1.5 text-slate-700 hover:bg-slate-100">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            {staff ? (
              <span className="rounded-md bg-slate-100 px-3 py-1.5 text-slate-600">Todas las empresas · {ROLE_LABEL[s.user.role]}</span>
            ) : ctx ? (
              <Link href="/empresa" className="rounded-md border border-slate-200 px-3 py-1.5 hover:bg-slate-50" title="Cambiar de empresa">
                {ctx.company.name} · <span className="text-slate-500">{ROLE_LABEL[ctx.role]}</span>
                <span className="ml-1 text-xs text-blue-700">cambiar</span>
              </Link>
            ) : (
              <Link href="/empresa" className="text-blue-700 hover:underline">Elegir empresa</Link>
            )}
            <span className="hidden text-slate-600 sm:inline">{s.user.name}</span>
            <form action={logoutAction}>
              <Button type="submit" variant="secondary">Salir</Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
