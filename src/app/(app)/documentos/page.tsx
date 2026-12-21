import Link from "next/link";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { DOC_META, DOC_STATUSES, DOC_STATUS_LABEL, DOC_TYPES, docNumber, parseDocType } from "@/lib/documents/labels";
import { Badge, Button, Card, Field, Select } from "@/components/ui";
import type { DocStatus, Prisma } from "@/generated/prisma/client";

export const metadata = { title: "Documentos · Helpdesk IT" };

const fday = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" });
const param = (v: string | string[] | undefined, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export default async function DocumentsPage(props: PageProps<"/documentos">) {
  const s = await requireUser();
  const staff = isStaff(s.user.role);
  const sp = await props.searchParams;
  const tipo = parseDocType(param(sp.tipo));
  const estadoRaw = param(sp.estado);
  const estado = (DOC_STATUSES as string[]).includes(estadoRaw) ? (estadoRaw as DocStatus) : null;
  const q = param(sp.q, 100);
  const where: Prisma.AssetDocumentWhereInput = {
    company: { active: true },
    ...(staff ? {} : { personId: s.user.id, status: { not: "BORRADOR" } }),
    ...(tipo ? { type: tipo } : {}),
    ...(estado ? { status: estado } : {}),
    ...(q && staff
      ? { OR: [{ person: { name: { contains: q, mode: "insensitive" } } }, { asset: { assetTag: { contains: q, mode: "insensitive" } } }, { asset: { hostname: { contains: q, mode: "insensitive" } } }] }
      : {}),
  };
  const docs = await db.assetDocument.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true, type: true, number: true, status: true, createdAt: true, maintenanceKind: true,
      company: { select: { name: true } }, asset: { select: { assetTag: true, hostname: true } }, person: { select: { name: true } },
    },
  });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{staff ? "Documentos" : "Mis documentos"}</h1>
        <p className="text-slate-600">
          {staff ? "Actas de entrega (IT-F-05) e informes de mantenimiento (IT-F-04). Se crean desde la ficha de cada equipo en el inventario." : "Actas de entrega e informes de mantenimiento de sus equipos. Los pendientes esperan su firma."}
        </p>
      </div>
      {staff && (
        <form className="flex flex-wrap items-end gap-3" method="get">
          <div className="w-full sm:w-56"><Field label="Buscar" name="q" defaultValue={q} placeholder="Persona o equipo" /></div>
          <div className="w-full sm:w-56">
            <Select label="Tipo" name="tipo" defaultValue={tipo ?? ""}>
              <option value="">Todos</option>
              {DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_META[t].short}</option>)}
            </Select>
          </div>
          <div className="w-full sm:w-56">
            <Select label="Estado" name="estado" defaultValue={estado ?? ""}>
              <option value="">Todos</option>
              {DOC_STATUSES.map((st) => <option key={st} value={st}>{DOC_STATUS_LABEL[st]}</option>)}
            </Select>
          </div>
          <Button type="submit" variant="secondary">Filtrar</Button>
        </form>
      )}
      {docs.length === 0 ? (
        <Card><p className="text-sm text-slate-600">No hay documentos.</p></Card>
      ) : (
        <ul className="divide-y rounded-xl border bg-white">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <Link href={`/documentos/${d.id}`} className="font-medium text-blue-700 hover:underline">{DOC_META[d.type].short} · {docNumber(d.type, d.number)}</Link>
                <p className="text-xs text-slate-500">
                  {d.asset.hostname ?? d.asset.assetTag}{d.person ? ` · ${d.person.name}` : ""}{staff ? ` · ${d.company.name}` : ""}
                  {d.maintenanceKind ? ` · ${d.maintenanceKind === "PREVENTIVO" ? "Preventivo" : "Correctivo"}` : ""} · {fday.format(d.createdAt)}
                </p>
              </div>
              <Badge>{!staff && d.status === "PENDIENTE_FIRMA" ? "Espera su firma" : DOC_STATUS_LABEL[d.status]}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
