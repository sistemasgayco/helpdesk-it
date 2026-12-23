"use client";

import { useState } from "react";
import { Select } from "@/components/ui";
import { categoryLink, type LinkFields } from "@/lib/tickets/category-link";

type Node = { id: string; name: string; slaHours: number | null; slaMode: "AUTOMATICO" | "MANUAL" | null } & LinkFields;
type Tree = (Node & { children: Node[] })[];

function ans(c: Node, parent?: Node) {
  if ((c.slaMode ?? parent?.slaMode) === "MANUAL") return " · ANS según la solicitud";
  const h = c.slaHours ?? parent?.slaHours;
  return h ? ` · ANS ${h} h` : "";
}

/** Selector de categoría › subcategoría con el ANS de cada una. Con showLink muestra el enlace de la elegida. */
export function CategorySelect({ tree, defaultValue, required, showLink }: { tree: Tree; defaultValue?: string; required?: boolean; showLink?: boolean }) {
  const [selected, setSelected] = useState(defaultValue ?? "");
  let link: ReturnType<typeof categoryLink> = null;
  if (showLink) {
    for (const c of tree) {
      if (c.id === selected) link = categoryLink(c);
      const s = c.children.find((x) => x.id === selected);
      if (s) link = categoryLink(s, c);
    }
  }
  return (
    <div>
      <Select label="Categoría" name="categoryId" defaultValue={defaultValue ?? ""} required={required} onChange={(e) => setSelected(e.target.value)}>
        <option value="">{required ? "Elija la categoría" : "Sin categoría"}</option>
        {tree.map((c) =>
          c.children.length === 0 ? (
            <option key={c.id} value={c.id}>{c.name}{ans(c)}</option>
          ) : (
            <optgroup key={c.id} label={c.name}>
              {c.children.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{ans(s, c)}</option>
              ))}
            </optgroup>
          ),
        )}
      </Select>
      {link && (
        <div role="status" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p><strong>Debe llenar este enlace</strong> para que TI pueda atender su solicitud. Se abre en otra pestaña; después vuelva aquí y cree el ticket.</p>
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block max-w-full break-words rounded-lg bg-amber-700 px-4 py-2 font-medium text-white hover:bg-amber-800">{link.label} ↗</a>
        </div>
      )}
    </div>
  );
}
