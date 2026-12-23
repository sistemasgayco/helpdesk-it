import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { listCategoryTree, listRequesters, listTicketAssets, requireTicketViewer } from "@/lib/tickets/access";
import { AssetSelect } from "../asset-select";
import { CategorySelect } from "../category-select";
import { createTicketAction } from "@/lib/tickets/actions";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/tickets/labels";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button, Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Nuevo ticket · Helpdesk IT" };

export default async function NewTicketPage(props: PageProps<"/tickets/nuevo">) {
  const v = await requireTicketViewer();
  const sp = await props.searchParams;

  // TI elige la empresa del ticket; el usuario final usa su empresa activa.
  const companies = v.staff ? await db.company.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const chosen = typeof sp.empresa === "string" ? sp.empresa : "";
  const company = v.staff ? (companies.find((c) => c.id === chosen) ?? null) : v.company;
  if (!v.staff && !company) redirect("/empresa");

  if (v.staff && !company) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <h1 className="text-2xl font-bold">Nuevo ticket</h1>
        <Card>
          <form method="get" className="space-y-4">
            <Select label="¿Para qué empresa es el ticket?" name="empresa" required defaultValue="">
              <option value="" disabled>Elija la empresa</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Button type="submit">Continuar</Button>
          </form>
        </Card>
      </div>
    );
  }

  const [categories, requesters, assets] = await Promise.all([
    listCategoryTree(),
    v.staff ? listRequesters(company!.id) : Promise.resolve([]),
    // El usuario solo ve los elementos que tiene asignados; TI ve todos los de la empresa.
    listTicketAssets(company!.id, v.staff ? undefined : v.user.id),
  ]);

  const soleAsset = (list: { id: string; parentId: string | null }[]) => {
    const top = list.filter((a) => !a.parentId || !list.some((p) => p.id === a.parentId));
    return top.length === 1 ? top[0].id : "";
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Nuevo ticket</h1>
        <p className="text-slate-600">
          Empresa: {company!.name}
          {v.staff && <> · <Link href="/tickets/nuevo" className="text-blue-700 hover:underline">cambiar</Link></>}
        </p>
      </div>
      <Card>
        <ActionForm action={createTicketAction}>
          {v.staff && (
            <>
              <input type="hidden" name="companyId" value={company!.id} />
              <Select label="Solicitante" name="requesterId" defaultValue={v.user.id}>
                {requesters.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.documentNumber}</option>)}
              </Select>
            </>
          )}
          <Field label="Título" name="title" required minLength={5} maxLength={150} placeholder="Ej.: No enciende el computador de recepción" />
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Descripción</span>
            <textarea
              name="description"
              required
              minLength={10}
              maxLength={10000}
              rows={7}
              placeholder="¿Qué pasa? ¿Desde cuándo? ¿Qué equipo o programa? ¿Algún mensaje de error?"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-base shadow-sm sm:text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Prioridad" name="priority" defaultValue="MEDIA">
              {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </Select>
            <CategorySelect tree={categories} required={categories.length > 0} showLink />
          </div>
          <div>
            {/* Si el usuario tiene un solo equipo, queda escogido de una vez. */}
            <AssetSelect assets={assets} grouped={v.staff} defaultValue={assets.some((a) => a.id === sp.elemento) ? String(sp.elemento) : !v.staff ? soleAsset(assets) : ""} />
            <p className="mt-1 text-xs text-slate-500">
              {v.staff ? "Agrupados por la persona que los tiene." : "Solo aparecen su equipo y sus elementos (monitor, teclado…). Si la falla no es de un equipo, elija «Ninguno»."}
            </p>
          </div>
          <SubmitButton>Crear ticket</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
