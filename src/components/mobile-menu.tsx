"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

/** Menú desplegable para celular. Se cierra solo al cambiar de página. */
export function MobileMenu({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <details key={pathname} className="group lg:hidden">
      <summary
        className="menu-toggle flex size-10 cursor-pointer items-center justify-center rounded-lg border border-slate-300 text-slate-700"
        aria-label="Abrir menú"
      >
        <svg viewBox="0 0 24 24" className="size-5 group-open:hidden" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
        </svg>
        <svg viewBox="0 0 24 24" className="hidden size-5 group-open:block" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
        </svg>
      </summary>
      <div className="absolute inset-x-0 top-full z-20 border-b border-slate-200 bg-white px-4 py-3 shadow-lg">{children}</div>
    </details>
  );
}
