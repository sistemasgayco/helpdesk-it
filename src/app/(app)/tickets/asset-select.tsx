import { assetLabel } from "@/lib/inventory/labels";
import { Select } from "@/components/ui";

type A = { id: string; assetTag: string; type: string; brand: string | null; model: string | null; assignedTo: { id: string; name: string } | null };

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
              {list.map((a) => <option key={a.id} value={a.id}>{assetLabel(a)}</option>)}
            </optgroup>
          ))
        : assets.map((a) => <option key={a.id} value={a.id}>{assetLabel(a)}</option>)}
    </Select>
  );
}
