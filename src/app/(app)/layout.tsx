import Link from "next/link";
import { requireUser, getCompanyContext, isStaff, ROLE_LABEL } from "@/lib/auth/dal";
import { logoutAction } from "@/lib/auth/actions";
import { Button } from "@/components/ui";
import { MobileMenu } from "@/components/mobile-menu";
import { canSeePurchases } from "@/lib/purchases/access";
import { NotificationBell } from "@/components/notification-bell";
import { db } from "@/lib/db";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const s = await requireUser();
  const ctx = await getCompanyContext();
  const isAdmin = s.user.role === "ADMINISTRADOR";
  const staff = isStaff(s.user.role);
  const unread = await db.notification.count({ where: { userId: s.user.id, readAt: null } });

  const nav = [
    { href: "/panel", label: "Panel", show: staff || !!ctx },
    { href: "/tickets", label: staff ? "Tickets" : "Mis tickets", show: staff || !!ctx },
    { href: "/inventario", label: "Inventario", show: staff },
    { href: "/mis-elementos", label: "Mis elementos", show: !staff },
    { href: "/compras", label: "Compras", show: await canSeePurchases(s.user) },
    { href: "/informes", label: "Informes", show: staff || s.user.canApprovePurchases },
    { href: "/admin", label: "Administración", show: isAdmin },
    { href: "/cuenta", label: "Mi cuenta", show: true },
  ].filter((n) => n.show);

  const scope = staff ? (
    <span className="rounded-md bg-slate-100 px-3 py-1.5 text-slate-600">Todas las empresas · {ROLE_LABEL[s.user.role]}</span>
  ) : ctx ? (
    <Link href="/empresa" className="rounded-md border border-slate-200 px-3 py-1.5 hover:bg-slate-50" title="Cambiar de empresa">
      {ctx.company.name} · <span className="text-slate-500">{ROLE_LABEL[ctx.role]}</span>
      <span className="ml-1 text-xs text-blue-700">cambiar</span>
    </Link>
  ) : (
    <Link href="/empresa" className="text-blue-700 hover:underline">Elegir empresa</Link>
  );

  const logout = (
    <form action={logoutAction}>
      <Button type="submit" variant="secondary" className="w-full lg:w-auto">Salir</Button>
    </form>
  );

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="relative mx-auto flex max-w-7xl min-[1800px]:max-w-[92vw] items-center gap-4 px-4 py-3 sm:px-6">
          <Link href="/panel" className="font-bold text-blue-700">Helpdesk IT</Link>

          {/* Escritorio, portátil y TV */}
          <nav className="hidden gap-1 text-sm lg:flex">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="whitespace-nowrap rounded-md px-3 py-1.5 text-slate-700 hover:bg-slate-100">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto">
            <NotificationBell initial={unread} />
          </div>
          <div className="hidden items-center gap-3 text-sm lg:flex">
            <div className="hidden xl:block">{scope}</div>
            <span className="hidden text-slate-600 xl:inline">{s.user.name}</span>
            {logout}
          </div>

          {/* Celular y tablet */}
          <div className="lg:hidden">
            <MobileMenu>
              <p className="pb-2 text-sm font-medium text-slate-800">{s.user.name}</p>
              <div className="pb-3 text-sm">{scope}</div>
              <nav className="flex flex-col border-t border-slate-100 py-2">
                {nav.map((n) => (
                  <Link key={n.href} href={n.href} className="rounded-md px-2 py-3 text-base text-slate-800 hover:bg-slate-100">
                    {n.label}
                  </Link>
                ))}
              </nav>
              {logout}
            </MobileMenu>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl min-[1800px]:max-w-[92vw] px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
