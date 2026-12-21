import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/dal";
import { Card } from "@/components/ui";
import { AssetStatusBadge } from "../inventario/asset-ui";
import { DOC_META, docNumber } from "@/lib/documents/labels";

export const metadata = { title: "Mis elementos · Helpdesk IT" };

export default async function MyAssetsPage() {
  const s = await requireUser();
  const assets = await db.asset.findMany({
    where: { assignedToId: s.user.id, company: { active: true } },
    orderBy: [{ company: { name: "asc" } }, { type: "asc" }],
    select: { id: true, assetTag: true, type: true, brand: true, model: true, serialNumber: true, status: true, parentId: true, company: { select: { name: true } } },
  });
  const toSign = await db.assetDocument.findMany({
    where: { personId: s.user.id, status: "PENDIENTE_FIRMA", company: { active: true } },
    select: { id: true, type: true, number: true },
    orderBy: { createdAt: "asc" },
  });
  // Cada equipo con sus elementos (monitor, teclado…) debajo.
  const ids = new Set(assets.map((a) => a.id));
  const top = assets.filter((a) => !a.parentId || !ids.has(a.parentId));
  const partsOf = (id: string) => assets.filter((a) => a.parentId === id);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Mis elementos</h1>
        <p className="text-slate-600">
          Equipos tecnológicos que TI le asignó{s.user.jobTitle ? ` para su cargo (${s.user.jobTitle})` : ""}. Si algo falla, cree un{" "}
          <Link href="/tickets/nuevo" className="text-blue-700 hover:underline">ticket</Link> y escoja el elemento.
        </p>
      </div>
      {toSign.length > 0 && (
        <Card className="border-amber-300 bg-amber-50">
          <h2 className="font-semibold">Documentos que esperan su firma</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {toSign.map((d) => <li key={d.id}><Link href={`/documentos/${d.id}`} className="text-blue-700 hover:underline">{DOC_META[d.type].short} · {docNumber(d.type, d.number)}</Link></li>)}
          </ul>
        </Card>
      )}
      <p className="text-sm"><Link href="/documentos" className="text-blue-700 hover:underline">Ver todas mis actas e informes</Link></p>
      {assets.length === 0 ? (
        <Card><p className="text-sm text-slate-600">No tiene elementos asignados. Si usa un equipo de la empresa, pida a TI que lo registre a su nombre.</p></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {top.map((a) => (
            <Card key={a.id}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{a.type}</h2>
                <AssetStatusBadge status={a.status} />
              </div>
              <dl className="mt-2 space-y-1 text-sm">
                <div><dt className="inline text-slate-500">Código: </dt><dd className="inline font-medium">{a.assetTag}</dd></div>
                {(a.brand || a.model) && <div><dt className="inline text-slate-500">Marca / modelo: </dt><dd className="inline">{[a.brand, a.model].filter(Boolean).join(" ")}</dd></div>}
                {a.serialNumber && <div><dt className="inline text-slate-500">Serial: </dt><dd className="inline break-all">{a.serialNumber}</dd></div>}
                <div><dt className="inline text-slate-500">Empresa: </dt><dd className="inline">{a.company.name}</dd></div>
              </dl>
              {partsOf(a.id).length > 0 && (
                <div className="mt-3 border-t pt-2">
                  <p className="text-xs font-medium uppercase text-slate-500">Con este equipo</p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {partsOf(a.id).map((c) => (
                      <li key={c.id}>
                        {c.type}{(c.brand || c.model) && <span className="text-slate-500"> · {[c.brand, c.model].filter(Boolean).join(" ")}</span>}
                        <span className="block text-xs text-slate-500">{c.assetTag}{c.serialNumber ? ` · S/N ${c.serialNumber}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <Link href={`/tickets/nuevo?elemento=${a.id}`} className="mt-3 inline-block text-sm font-medium text-blue-700 hover:underline">Reportar una falla de este equipo</Link>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
