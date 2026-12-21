"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Latest = { id: string; title: string } | null;

/** Evento para pedirle a la campana que vuelva a consultar (p. ej. tras marcar como leídos). */
export const BELL_EVENT = "avisos:actualizar";

/** Botón "Marcar todos como leídos" que también actualiza la campana. */
export function MarkAllReadButton({ action }: { action: () => Promise<void> }) {
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await action();
        window.dispatchEvent(new Event(BELL_EVENT));
        setPending(false);
      }}
      className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
    >
      {pending ? "Procesando…" : "Marcar todos como leídos"}
    </button>
  );
}

/**
 * Campana de avisos. Consulta cada 45 s (y al volver a la pestaña) cuántos
 * avisos hay sin leer; si llega uno nuevo muestra un mensaje emergente.
 */
export function NotificationBell({ initial }: { initial: number }) {
  const [unread, setUnread] = useState(initial);
  const [toast, setToast] = useState<Latest>(null);
  const lastSeen = useRef<string | null>(null);
  const pathname = usePathname();

  // El servidor manda un número nuevo al navegar o al marcar como leídos.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setUnread(initial);
  }

  useEffect(() => {
    let alive = true;
    async function check() {
      try {
        const r = await fetch("/api/notificaciones", { cache: "no-store" });
        if (!r.ok) return;
        const d = (await r.json()) as { unread: number; latest: Latest };
        if (!alive) return;
        setUnread(d.unread);
        if (d.latest && lastSeen.current !== null && d.latest.id !== lastSeen.current) setToast(d.latest);
        lastSeen.current = d.latest?.id ?? "";
      } catch {
        // Sin conexión: se intenta en la próxima vuelta.
      }
    }
    check();
    const t = setInterval(() => document.visibilityState === "visible" && check(), 45_000);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    window.addEventListener(BELL_EVENT, onFocus);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(BELL_EVENT, onFocus);
    };
  }, [pathname]);

  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = unread > 0 ? `(${unread}) ${base}` : base;
  }, [unread, pathname]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <>
      <Link
        href="/notificaciones"
        className="relative flex size-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
        aria-label={unread > 0 ? `Avisos: ${unread} sin leer` : "Avisos"}
        title="Avisos"
      >
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-xs font-bold leading-5 text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
      {toast && (
        <div role="status" className="fixed bottom-4 right-4 z-50 w-[min(92vw,24rem)] rounded-lg border border-amber-300 bg-amber-50 p-4 shadow-lg">
          <p className="text-xs font-semibold uppercase text-amber-800">Nuevo aviso</p>
          <a href={`/api/notificaciones/${toast.id}/abrir`} className="mt-1 block font-medium text-slate-900 hover:underline">{toast.title}</a>
          <button type="button" onClick={() => setToast(null)} className="absolute right-2 top-2 rounded px-2 text-slate-500 hover:bg-amber-100" aria-label="Cerrar">×</button>
        </div>
      )}
    </>
  );
}
