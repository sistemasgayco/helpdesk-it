import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/dal";
import { Card } from "@/components/ui";
import { AssetStatusBadge } from "../inventario/asset-ui";

export const metadata = { title: "Mis elementos · Helpdesk IT" };

export default async function MyAssetsPage() {
  const s = await requireUser();
  const assets = await db.asset.findMany({
    where: { assignedToId: s.user.id, company: { active: true } },
    orderBy: [{ company: { name: "asc" } }, { type: "asc" }],
    select: { id: true, assetTag: true, type: true, brand: true, model: true, serialNumber: true, status: true, company: { select: { name: true } } },
  });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Mis elementos</h1>
        <p className="text-slate-600">
          Equipos tecnológicos que TI le asignó{s.user.jobTitle ? ` para su cargo (${s.user.jobTitle})` : ""}. Si algo falla, cree un{" "}
          <Link href="/tickets/nuevo" className="text-blue-700 hover:underline">ticket</Link> y escoja el elemento.
        </p>
      </div>
      {assets.length === 0 ? (
        <Card><p className="text-sm text-slate-600">No tiene elementos asignados. Si usa un equipo de la empresa, pida a TI que lo registre a su nombre.</p></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {assets.map((a) => (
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
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
