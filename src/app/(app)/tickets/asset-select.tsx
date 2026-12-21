import { assetLabel } from "@/lib/inventory/labels";
import { Select } from "@/components/ui";

type A = { id: string; assetTag: string; type: string; brand: string | null; model: string | null; parentId?: string | null; assignedTo: { id: string; name: string } | null };

/** Cada equipo seguido de sus elementos (monitor, teclado…), marcados con «↳». */
function withComponents(list: A[]) {
  const ids = new Set(list.map((a) => a.id));
  const top = list.filter((a) => !a.parentId || !ids.has(a.parentId));
  return top.flatMap((p) => [{ a: p, child: false }, ...list.filter((c) => c.parentId === p.id).map((c) => ({ a: c, child: true }))]);
}

/** Selector del elemento afectado. Para TI agrupa los elementos por quién los tiene. */
export function AssetSelect({ assets, grouped, defaultValue = "", label = "Elemento afectado" }: { assets: A[]; grouped: boolean; defaultValue?: string; label?: string }) {
  const groups = new Map<string, A[]>();
  for (const a of assets) {
    const k = a.assignedTo?.name ?? "Sin asignar (bodega / compartidos)";
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  return (
    <Select label={label} name="assetId" defaultValue={defaultValue}>
      <option value="">{assets.length ? "Ninguno / no aplica" : "No hay elementos registrados"}</option>
      {grouped
        ? [...groups].map(([holder, list]) => (
            <optgroup key={holder} label={holder}>
              {withComponents(list).map(({ a, child }) => <option key={a.id} value={a.id}>{child ? "\u00a0\u00a0↳ " : ""}{assetLabel(a)}</option>)}
            </optgroup>
          ))
        : withComponents(assets).map(({ a, child }) => <option key={a.id} value={a.id}>{child ? "\u00a0\u00a0↳ " : ""}{assetLabel(a)}</option>)}
    </Select>
  );
}
