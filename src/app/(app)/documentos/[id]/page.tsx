import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { isStaff, requireUser } from "@/lib/auth/dal";
import { findVisibleDoc } from "@/lib/documents/access";
import { DOC_META, DOC_STATUS_LABEL, MAX_ITEMS, docNumber, type ActaData, type MantData } from "@/lib/documents/labels";
import { signAsPersonAction, signAsTiAction, updateDocumentAction, voidDocumentAction } from "@/lib/documents/actions";
import { pngDataUrl } from "@/lib/documents/signature";
import { DocumentSheet } from "@/components/document-sheet";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, Select } from "@/components/ui";
import { SignatureForm } from "../signature-form";

export const metadata = { title: "Documento · Helpdesk IT" };

const area = "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-base shadow-sm sm:text-sm";

export default async function DocumentPage(props: PageProps<"/documentos/[id]">) {
  const s = await requireUser();
  const { id } = await props.params;
  if (!/^[a-z0-9]{20,40}$/.test(id)) notFound();
  const doc = await findVisibleDoc(s.user, id);
  if (!doc) notFound();
  const staff = isStaff(s.user.role);
  const meta = DOC_META[doc.type];
  const me = await db.user.findUnique({ where: { id: s.user.id }, select: { signatureAt: true } });
  const people = staff && doc.status === "BORRADOR"
    ? await db.user.findMany({
        where: { active: true, OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId: doc.companyId } } }] },
        select: { id: true, name: true, documentNumber: true },
        orderBy: { name: "asc" },
      })
    : [];
  const acta = doc.type === "ACTA_ENTREGA" ? (doc.data as ActaData) : null;
  const mant = doc.type === "MANTENIMIENTO" ? (doc.data as MantData) : null;
  const mine = doc.personId === s.user.id;
  const common = (acta ?? mant) as ActaData | MantData;
  const rows = acta ? [...acta.items, ...Array.from({ length: Math.max(0, Math.min(3, MAX_ITEMS - acta.items.length)) }, () => ({ serial: "", descripcion: "", cantidad: 1, observacion: "" }))] : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={staff ? `/inventario/${doc.asset.id}` : "/documentos"} className="text-sm text-blue-700 hover:underline">← {staff ? doc.asset.assetTag : "Mis documentos"}</Link>
          <h1 className="mt-2 text-2xl font-bold">{meta.short} <span className="font-normal text-slate-500">· {docNumber(doc.type, doc.number)}</span></h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <Badge>{DOC_STATUS_LABEL[doc.status]}</Badge>
            <span>{doc.company.name}</span>
            <span>· Equipo {doc.asset.hostname ?? doc.asset.assetTag}</span>
            {mant && <span>· {mant.tipo === "PREVENTIVO" ? "Preventivo" : "Correctivo"}</span>}
          </div>
        </div>
        {doc.status !== "BORRADOR" && (
          <a href={`/imprimir/${doc.id}`} target="_blank" className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50">Imprimir / guardar PDF</a>
        )}
      </div>

      {/* Firma de la persona */}
      {mine && doc.status === "PENDIENTE_FIRMA" && (
        <Card className="border-amber-300 bg-amber-50">
          <h2 className="font-semibold">Este documento espera su firma</h2>
          {me?.signatureAt ? (
            <ActionForm action={signAsPersonAction} className="mt-3 space-y-3">
              <input type="hidden" name="docId" value={doc.id} />
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" className="mt-0.5 size-4" />
                <span>Revisé el documento y estoy de acuerdo con su contenido{acta ? ": recibí los elementos descritos" : ""}.</span>
              </label>
              <SubmitButton>Firmar el documento</SubmitButton>
            </ActionForm>
          ) : (
            <div className="mt-3 max-w-xl">
              <p className="mb-3 text-sm text-slate-700">Para firmar, primero registre su firma digital. Solo se hace una vez.</p>
              <SignatureForm back={`/documentos/${doc.id}`} />
            </div>
          )}
        </Card>
      )}

      {/* TI: editar el borrador y firmar */}
      {staff && doc.status === "BORRADOR" && (
        <Card>
          <h2 className="font-semibold">Diligenciar</h2>
          <p className="text-xs text-slate-500">Mientras sea borrador puede cambiar todo. Al firmar como TI el contenido queda bloqueado.</p>
          <ActionForm action={updateDocumentAction} className="mt-4 space-y-4">
            <input type="hidden" name="docId" value={doc.id} />
            <div className="grid gap-3 md:grid-cols-3">
              <Select label={acta ? "Persona que recibe" : "Solicitante"} name="personId" defaultValue={doc.personId ?? ""}>
                <option value="">— Elija —</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.documentNumber}</option>)}
              </Select>
              <Field label="Cargo" name="cargo" defaultValue={common.cargo} maxLength={120} />
              <Field label="Área" name="area" defaultValue={common.area} maxLength={120} />
              <Field label="Host name" name="hostname" defaultValue={common.hostname} maxLength={63} />
              {acta && <Field label="Fecha de entrega" name="fecha" type="date" defaultValue={acta.fecha} required />}
              {mant && (
                <>
                  <Field label="Fecha de solicitud" name="fechaSolicitud" type="date" defaultValue={mant.fechaSolicitud} required />
                  <Field label="Fecha de realización" name="fechaRealizacion" type="date" defaultValue={mant.fechaRealizacion} required />
                  <Select label="Tipo de mantenimiento" name="tipo" defaultValue={mant.tipo}>
                    <option value="PREVENTIVO">Preventivo</option>
                    <option value="CORRECTIVO">Correctivo</option>
                  </Select>
                  <Field label="Modelo" name="modelo" defaultValue={mant.modelo} maxLength={120} />
                  <Field label="Número de serie" name="serie" defaultValue={mant.serie} maxLength={80} />
                </>
              )}
            </div>
            {acta && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="p-1">Serial</th><th className="p-1">Descripción</th><th className="w-20 p-1">Cant.</th><th className="p-1">Observación</th></tr></thead>
                  <tbody>
                    {rows.map((it, i) => (
                      <tr key={i}>
                        <td className="p-1"><input name="itemSerial" defaultValue={it.serial} maxLength={80} aria-label={`Serial ${i + 1}`} className="w-full rounded border border-slate-300 px-2 py-1" /></td>
                        <td className="p-1"><input name="itemDesc" defaultValue={it.descripcion} maxLength={200} aria-label={`Descripción ${i + 1}`} className="w-full rounded border border-slate-300 px-2 py-1" /></td>
                        <td className="p-1"><input name="itemQty" type="number" min={1} max={999} defaultValue={it.cantidad} aria-label={`Cantidad ${i + 1}`} className="w-full rounded border border-slate-300 px-2 py-1" /></td>
                        <td className="p-1"><input name="itemObs" defaultValue={it.observacion} maxLength={200} aria-label={`Observación ${i + 1}`} className="w-full rounded border border-slate-300 px-2 py-1" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-1 text-xs text-slate-500">Las filas sin descripción no se guardan. Guarde para que aparezcan más filas (máximo {MAX_ITEMS}).</p>
              </div>
            )}
            {acta && (
              <fieldset className="text-sm">
                <legend className="font-medium text-slate-700">¿Se entregaron elementos para devolución a corto plazo?</legend>
                <label className="mr-4"><input type="radio" name="devolucionCortoPlazo" value="SI" defaultChecked={acta.devolucionCortoPlazo === "SI"} /> Sí</label>
                <label><input type="radio" name="devolucionCortoPlazo" value="NO" defaultChecked={acta.devolucionCortoPlazo === "NO"} /> No</label>
              </fieldset>
            )}
            {mant && (
              <>
                <label className="block text-sm"><span className="font-medium text-slate-700">Dispositivos retirados e instalados</span><textarea name="dispositivos" rows={3} maxLength={3000} defaultValue={mant.dispositivos} className={area} /></label>
                <label className="block text-sm"><span className="font-medium text-slate-700">Software instalado</span><textarea name="software" rows={3} maxLength={3000} defaultValue={mant.software} className={area} /></label>
              </>
            )}
            <label className="block text-sm"><span className="font-medium text-slate-700">Observaciones</span><textarea name="observaciones" rows={4} maxLength={3000} defaultValue={common.observaciones} className={area} /></label>
            <SubmitButton variant="secondary">Guardar cambios</SubmitButton>
          </ActionForm>

          <div className="mt-6 border-t pt-4">
            {me?.signatureAt ? (
              <ActionForm action={signAsTiAction} className="space-y-2">
                <input type="hidden" name="docId" value={doc.id} />
                <p className="text-sm text-slate-600">Guarde los cambios antes de firmar. Al firmar, el documento queda bloqueado y se le pide la firma a {doc.person?.name ?? "la persona"}.</p>
                <SubmitButton>Firmar como TI y enviar a firma</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-sm text-amber-700">Para firmar como TI, primero registre su firma en <Link href="/cuenta#firma" className="underline">Mi cuenta</Link>.</p>
            )}
          </div>
        </Card>
      )}

      <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
        <DocumentSheet doc={doc} logo={pngDataUrl(doc.company.logoPng)} tiSig={pngDataUrl(doc.tiSignature)} personSig={pngDataUrl(doc.personSignature)} />
      </div>

      {staff && doc.status !== "ANULADO" && (
        <details className="max-w-xl">
          <summary className="cursor-pointer text-sm text-red-700">Anular este documento</summary>
          <ActionForm action={voidDocumentAction} className="mt-2 space-y-2">
            <input type="hidden" name="docId" value={doc.id} />
            <Field label="Motivo" name="reason" required minLength={5} maxLength={500} placeholder="Ej.: error en el serial del monitor; se hace uno nuevo" />
            <SubmitButton variant="danger">Anular</SubmitButton>
            <p className="text-xs text-slate-500">El documento no se borra: queda marcado como anulado con el motivo.</p>
          </ActionForm>
        </details>
      )}
      <p className="text-xs text-slate-400">Creado por {doc.createdBy.name}.</p>
    </div>
  );
}
