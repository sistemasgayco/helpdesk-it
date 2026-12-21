import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { ocsConfigured } from "@/lib/ocs/reader";
import { STALE_DAYS, lastSyncRun, staleCutoff } from "@/lib/ocs/sync";
import { applyRulesAction, classifyComputerAction, createRuleAction, deleteRuleAction, ignoreComputerAction, syncNowAction } from "@/lib/ocs/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Badge, Card, Field, Select } from "@/components/ui";

export const metadata = { title: "OCS Inventory · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });
const FIELD_LABEL = { TAG: "TAG del agente", DESCRIPCION: "Descripción", HOSTNAME: "Hostname", DOMINIO: "Dominio / grupo de trabajo" } as const;
const OP_LABEL = { IGUAL: "es igual a", CONTIENE: "contiene", EMPIEZA: "empieza por" } as const;

export default async function OcsPage(props: PageProps<"/inventario/ocs">) {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/panel?sin-permiso=1");
  const sp = await props.searchParams;
  const showIgnored = sp.ignorados === "1";
  const configured = ocsConfigured();

  const [run, pending, ignoredCount, linked, stale, rules, companies, areas] = await Promise.all([
    lastSyncRun(),
    db.ocsComputer.findMany({ where: { assetId: null, ignored: showIgnored }, orderBy: { hostname: "asc" }, take: 300 }),
    db.ocsComputer.count({ where: { assetId: null, ignored: true } }),
    db.ocsComputer.count({ where: { assetId: { not: null } } }),
    db.ocsComputer.count({ where: { assetId: { not: null }, lastSeenAt: { lt: staleCutoff() } } }),
    db.ocsRule.findMany({ orderBy: [{ priority: "asc" }, { createdAt: "asc" }], include: { company: { select: { name: true } }, area: { select: { name: true } } } }),
    db.company.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.area.findMany({ where: { active: true, company: { active: true } }, select: { id: true, name: true, companyId: true, company: { select: { name: true } } }, orderBy: [{ company: { name: "asc" } }, { name: "asc" }] }),
  ]);

  const areaOptions = (
    <>
      <option value="">Sin área</option>
      {companies.map((c) => {
        const list = areas.filter((a) => a.companyId === c.id);
        return list.length ? (
          <optgroup key={c.id} label={c.name}>
            {list.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </optgroup>
        ) : null;
      })}
    </>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/inventario" className="text-sm text-blue-700 hover:underline">← Inventario</Link>
          <h1 className="mt-2 text-2xl font-bold">OCS Inventory</h1>
          <p className="text-slate-600">Los equipos de OCS se sincronizan cada hora. Se emparejan por hostname y serial; nunca se borra nada.</p>
        </div>
        {configured && (
          <ActionForm action={syncNowAction} className="space-y-2">
            <SubmitButton>Sincronizar ahora</SubmitButton>
          </ActionForm>
        )}
      </div>

      {!configured && <Alert kind="info">Falta configurar la conexión con OCS (OCS_DB_* en el archivo .env del servidor).</Alert>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-sm text-slate-600">Última sincronización</p>
          {run ? (
            <>
              <p className="mt-1 font-semibold">{fmt.format(run.startedAt)}</p>
              <p className={`text-xs ${run.ok === false ? "text-red-700" : "text-slate-500"}`}>
                {run.ok === null ? "En curso…" : run.ok ? `${run.seen} equipos · ${run.trigger}` : `Falló: ${run.error}`}
              </p>
            </>
          ) : <p className="mt-1 text-sm text-slate-500">Nunca</p>}
        </Card>
        <Card><p className="text-sm text-slate-600">En el inventario</p><p className="mt-1 text-3xl font-bold">{linked}</p></Card>
        <Card><p className="text-sm text-slate-600">Por clasificar</p><p className={`mt-1 text-3xl font-bold ${pending.length && !showIgnored ? "text-amber-700" : ""}`}>{showIgnored ? "—" : pending.length}</p></Card>
        <Card>
          <p className="text-sm text-slate-600">Sin reporte hace más de {STALE_DAYS} días</p>
          <p className="mt-1 text-3xl font-bold">{stale}</p>
          {stale > 0 && <Link href="/inventario?ocs=sin-reporte" className="text-xs text-blue-700 hover:underline">Ver cuáles</Link>}
        </Card>
      </div>

      <Card className="overflow-x-auto p-0 sm:p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-6">
          <h2 className="font-semibold">{showIgnored ? "Equipos ignorados" : "Por clasificar"}</h2>
          <Link href={showIgnored ? "/inventario/ocs" : "/inventario/ocs?ignorados=1"} className="text-sm text-blue-700 hover:underline">
            {showIgnored ? "Ver por clasificar" : `Ver ignorados (${ignoredCount})`}
          </Link>
        </div>
        {pending.length === 0 ? (
          <p className="px-4 py-4 text-sm text-slate-600 sm:px-6">{showIgnored ? "No hay equipos ignorados." : "No hay equipos pendientes."}</p>
        ) : (
          <table className="rtable mt-3 w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr><th className="px-4 py-3">Equipo</th><th className="px-4 py-3">TAG / descripción</th><th className="px-4 py-3">Último usuario</th><th className="px-4 py-3">Agregar al inventario</th></tr>
            </thead>
            <tbody className="divide-y">
              {pending.map((c) => (
                <tr key={c.id} className="align-top">
                  <td data-label="Equipo" className="px-4 py-3">
                    <p className="font-medium">{c.hostname}</p>
                    <p className="text-xs text-slate-500">{[c.manufacturer, c.model].filter(Boolean).join(" ")}{c.serialNumber ? ` · S/N ${c.serialNumber}` : ""}</p>
                    <p className="text-xs text-slate-500">{c.ipAddress ?? ""}{c.lastSeenAt ? ` · visto ${fmt.format(c.lastSeenAt)}` : ""}</p>
                  </td>
                  <td data-label="TAG / descripción" className="px-4 py-3">
                    {c.tag && <Badge>{c.tag}</Badge>}
                    <p className="mt-1 break-words text-slate-700">{c.description ?? <span className="text-slate-400">Sin descripción</span>}</p>
                  </td>
                  <td data-label="Último usuario" className="px-4 py-3 text-slate-700">{c.lastUser ?? "—"}{c.domain ? <span className="block text-xs text-slate-500">{c.domain}</span> : null}</td>
                  <td data-label="Agregar" className="px-4 py-3">
                    {!showIgnored && (
                      <ActionForm action={classifyComputerAction} className="space-y-2 sm:w-64">
                        <input type="hidden" name="computerId" value={c.id} />
                        <Select name="companyId" aria-label="Empresa" required defaultValue="">
                          <option value="" disabled>Empresa…</option>
                          {companies.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}
                        </Select>
                        {areas.length > 0 && <Select name="areaId" aria-label="Área" defaultValue="">{areaOptions}</Select>}
                        <SubmitButton variant="secondary" className="w-full">Agregar</SubmitButton>
                      </ActionForm>
                    )}
                    <form action={ignoreComputerAction} className="mt-2">
                      <input type="hidden" name="computerId" value={c.id} />
                      <button type="submit" className="text-xs text-slate-600 hover:underline">{showIgnored ? "Dejar de ignorar" : "Ignorar (no es de inventario)"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Reglas de clasificación</h2>
            <p className="text-sm text-slate-600">Deciden a qué empresa (y área) va cada equipo nuevo de OCS. Se usa la primera que coincida (menor prioridad primero). No distinguen mayúsculas ni tildes.</p>
          </div>
          {rules.length > 0 && (
            <ActionForm action={applyRulesAction} className="space-y-2">
              <SubmitButton variant="secondary">Aplicar reglas a los pendientes</SubmitButton>
            </ActionForm>
          )}
        </div>
        <ul className="mt-3 divide-y text-sm">
          {rules.length === 0 && <li className="py-2 text-slate-500">Aún no hay reglas.</li>}
          {rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="text-xs text-slate-500">#{r.priority}</span> Si <strong>{FIELD_LABEL[r.field]}</strong> {OP_LABEL[r.op]} «{r.value}» → <strong>{r.company.name}</strong>{r.area ? ` · ${r.area.name}` : ""}
              </span>
              <form action={deleteRuleAction}>
                <input type="hidden" name="ruleId" value={r.id} />
                <button type="submit" className="text-xs text-red-700 hover:underline">borrar</button>
              </form>
            </li>
          ))}
        </ul>
        <ActionForm action={createRuleAction} className="mt-4 grid gap-3 border-t pt-4 md:grid-cols-3 xl:grid-cols-6 xl:items-end">
          <Select label="Campo" name="field" defaultValue="TAG">
            {Object.entries(FIELD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select label="Condición" name="op" defaultValue="CONTIENE">
            {Object.entries(OP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Field label="Texto" name="value" required maxLength={100} placeholder="Ej.: GAYCO" />
          <Select label="Empresa" name="companyId" required defaultValue="">
            <option value="" disabled>Elija…</option>
            {companies.map((co) => <option key={co.id} value={co.id}>{co.name}</option>)}
          </Select>
          <Select label="Área (opcional)" name="areaId" defaultValue="">{areaOptions}</Select>
          <div className="flex items-end gap-2">
            <div className="w-20"><Field label="Prioridad" name="priority" type="number" min={1} max={999} defaultValue={100} /></div>
            <SubmitButton className="whitespace-nowrap">Crear regla</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
