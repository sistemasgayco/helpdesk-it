"use client";
// Líneas con cursor: al pasar el mouse (o tocar) muestra los valores del punto.
import { useEffect, useRef, useState } from "react";
import { SERIES } from "./charts";

type Series = { name: string; values: number[] };

export function LineChart({ labels, series, height = 240, caption }: { labels: string[]; series: Series[]; height?: number; caption: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pad = { l: 32, r: 12, t: 12, b: 26 };
  const w = Math.max(width - pad.l - pad.r, 10);
  const h = height - pad.t - pad.b;
  const maxV = Math.max(1, ...series.flatMap((s) => s.values));
  const step = maxV <= 5 ? 1 : Math.ceil(maxV / 4 / (maxV > 50 ? 10 : 1)) * (maxV > 50 ? 10 : 1);
  const top = Math.ceil(maxV / step) * step;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  const x = (i: number) => pad.l + (labels.length <= 1 ? w / 2 : (i / (labels.length - 1)) * w);
  const y = (v: number) => pad.t + h - (v / top) * h;
  const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(w / 70))));

  function move(clientX: number) {
    const r = box.current!.getBoundingClientRect();
    const rel = clientX - r.left - pad.l;
    const i = Math.round((rel / w) * (labels.length - 1));
    setHover(Math.min(labels.length - 1, Math.max(0, i)));
  }

  return (
    <figure>
      <ul className="mb-2 flex flex-wrap gap-4 text-sm text-slate-700">
        {series.map((s, i) => (
          <li key={s.name} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ background: SERIES[i] }} aria-hidden="true" /> {s.name}
          </li>
        ))}
      </ul>
      <div ref={box} className="relative select-none" style={{ height }} onMouseMove={(e) => move(e.clientX)} onMouseLeave={() => setHover(null)} onTouchStart={(e) => move(e.touches[0].clientX)} onTouchMove={(e) => move(e.touches[0].clientX)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={caption}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={pad.l + w} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={1} />
                <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#64748b">{t}</text>
              </g>
            ))}
            {labels.map((l, i) => i % every === 0 && (
              <text key={l} x={x(i)} y={height - 6} textAnchor="middle" fontSize={11} fill="#64748b">{l}</text>
            ))}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + h} stroke="#94a3b8" strokeWidth={1} />}
            {series.map((s, si) => (
              <polyline key={s.name} fill="none" stroke={SERIES[si]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
            ))}
            {hover !== null && series.map((s, si) => (
              <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r={4.5} fill={SERIES[si]} stroke="#fff" strokeWidth={2} />
            ))}
          </svg>
        )}
        {hover !== null && (
          <div className="pointer-events-none absolute top-0 z-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md" style={{ left: Math.min(x(hover) + 10, Math.max(0, width - 150)) }}>
            <p className="font-semibold text-slate-900">{labels[hover]}</p>
            {series.map((s, si) => (
              <p key={s.name} className="flex items-center gap-1.5 text-slate-700">
                <span className="size-2 rounded-full" style={{ background: SERIES[si] }} /> {s.name}: <strong className="tabular-nums">{s.values[hover]}</strong>
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-blue-700">Ver como tabla</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500"><tr><th className="py-1 pr-3">Periodo</th>{series.map((s) => <th key={s.name} className="py-1 pr-3">{s.name}</th>)}</tr></thead>
            <tbody className="tabular-nums">
              {labels.map((l, i) => <tr key={l} className="border-t border-slate-100"><td className="py-1 pr-3">{l}</td>{series.map((s) => <td key={s.name} className="py-1 pr-3">{s.values[i]}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
