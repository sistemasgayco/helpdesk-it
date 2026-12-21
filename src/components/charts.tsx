// Gráficas sencillas sin librerías externas. Colores de la paleta validada
// (slots categóricos en orden fijo); el texto siempre en tonos de texto.
import type { ReactNode } from "react";

export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const nf = new Intl.NumberFormat("es-CO");

/** Barras horizontales de una sola serie, con su valor al final. */
export function HBars({ rows, format = (n) => nf.format(n), max: maxRows = 8, empty = "Sin datos en el periodo." }: {
  rows: (readonly [string, number])[];
  format?: (n: number) => string;
  max?: number;
  empty?: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  // Más de `max` categorías: el resto se agrupa en "Otras".
  const shown = rows.length > maxRows ? [...rows.slice(0, maxRows - 1), ["Otras", rows.slice(maxRows - 1).reduce((a, r) => a + r[1], 0)] as const] : rows;
  const top = Math.max(...shown.map((r) => r[1]), 1);
  return (
    <ul className="space-y-2.5">
      {shown.map(([label, value]) => (
        <li key={label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,14rem)_1fr_auto]" title={`${label}: ${format(value)}`}>
          <span className="truncate text-slate-700">{label}</span>
          <span className="h-3 rounded-r bg-slate-100">
            <span className="block h-3 rounded-r-[4px]" style={{ width: `${Math.max((value / top) * 100, value > 0 ? 1.5 : 0)}%`, background: SERIES[0] }} />
          </span>
          <span className="text-right tabular-nums font-medium text-slate-900">{format(value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Una barra dividida en partes (p. ej. tickets abiertos por estado). */
export function SegmentedBar({ parts }: { parts: { label: string; value: number }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (total === 0) return <p className="text-sm text-slate-500">No hay tickets abiertos.</p>;
  return (
    <div>
      <div className="flex h-7 gap-[2px]" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(", ")}>
        {parts.map((p, i) => p.value > 0 && (
          <div key={p.label} className="flex items-center justify-center overflow-hidden rounded text-xs font-semibold text-white" style={{ flexGrow: p.value, flexBasis: 0, background: SERIES[i] }} title={`${p.label}: ${p.value} (${Math.round((p.value / total) * 100)}%)`}>
            <span className="truncate px-1 [text-shadow:0_0_2px_rgba(0,0,0,.45)]">{p.value}</span>
          </div>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: SERIES[i] }} aria-hidden="true" />
            {p.label} <span className="tabular-nums text-slate-500">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Indicador grande (número titular). */
export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p className={`mt-1 text-3xl font-bold tabular-nums ${tone === "bad" ? "text-red-700" : tone === "good" ? "text-green-700" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
