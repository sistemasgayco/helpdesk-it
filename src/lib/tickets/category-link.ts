/** Enlace de una categoría para mostrar en sus tickets; la subcategoría sin enlace usa el de su categoría. */
export type LinkFields = { linkUrl: string | null; linkLabel: string | null };

export function categoryLink(c: LinkFields | null | undefined, parent?: LinkFields | null) {
  const src = c?.linkUrl ? c : parent?.linkUrl ? parent : null;
  return src?.linkUrl ? { url: src.linkUrl, label: src.linkLabel || src.linkUrl } : null;
}

/** Solo enlaces web: nunca javascript:, data: ni direcciones con usuario y clave. */
export function parseLink(v: string): string | null | "invalid" {
  if (!v) return null;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : "invalid";
  } catch {
    return "invalid";
  }
}
