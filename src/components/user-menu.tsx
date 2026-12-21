"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";

/** Menú de la persona en escritorio: nombre corto en la barra; nombre completo, alcance y salida al desplegar. */
export function UserMenu({ name, children }: { name: string; children: ReactNode }) {
  const pathname = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      const d = ref.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  const parts = name.trim().split(/\s+/);
  const initials = (parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length > 2 ? parts.length - 2 : 1][0] : "");
  return (
    <details key={pathname} ref={ref} className="relative">
      <summary className="menu-toggle flex cursor-pointer list-none items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 py-1 pl-1 pr-2 text-sm text-slate-700 hover:bg-slate-50" aria-label="Menú de la cuenta">
        <span className="flex size-7 items-center justify-center rounded-full bg-blue-700 text-xs font-semibold uppercase text-white">{initials}</span>
        <span className="max-w-[9rem] truncate">{parts[0]}</span>
        <svg viewBox="0 0 20 20" className="size-4 text-slate-400" fill="currentColor" aria-hidden="true"><path d="M5.5 7.5 10 12l4.5-4.5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" /></svg>
      </summary>
      <div className="absolute right-0 top-full z-30 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-lg">{children}</div>
    </details>
  );
}
