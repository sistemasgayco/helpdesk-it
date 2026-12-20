import { Select } from "@/components/ui";

type Tree = { id: string; name: string; slaHours: number | null; children: { id: string; name: string; slaHours: number | null }[] }[];

const ans = (h: number | null) => (h ? ` · ANS ${h} h` : "");

/** Selector de categoría › subcategoría con el ANS de cada una. */
export function CategorySelect({ tree, defaultValue, required }: { tree: Tree; defaultValue?: string; required?: boolean }) {
  return (
    <Select label="Categoría" name="categoryId" defaultValue={defaultValue ?? ""} required={required}>
      <option value="">{required ? "Elija la categoría" : "Sin categoría"}</option>
      {tree.map((c) =>
        c.children.length === 0 ? (
          <option key={c.id} value={c.id}>{c.name}{ans(c.slaHours)}</option>
        ) : (
          <optgroup key={c.id} label={c.name}>
            {c.children.map((s) => (
              <option key={s.id} value={s.id}>{s.name}{ans(s.slaHours ?? c.slaHours)}</option>
            ))}
          </optgroup>
        ),
      )}
    </Select>
  );
}
