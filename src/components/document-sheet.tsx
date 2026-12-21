// Formato IT-F-05 / IT-F-04 tal como se imprime. Lo usan la vista del documento y la página de impresión.
/* eslint-disable @next/next/no-img-element -- imágenes en data: URL (firmas y logos), no necesitan optimización */
import { DOC_META, MAINT_KIND_LABEL, docNumber, type ActaData, type MantData } from "@/lib/documents/labels";
import type { DocStatus, DocType } from "@/generated/prisma/client";

const fday = (v: string) => (v ? new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeZone: "America/Bogota" }).format(new Date(`${v}T12:00:00-05:00`)) : "");
const fdt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });

export type SheetDoc = {
  type: DocType;
  number: number;
  status: DocStatus;
  data: unknown;
  contentHash: string | null;
  tiSignedAt: Date | null;
  personSignedAt: Date | null;
  voidedAt: Date | null;
  voidReason: string | null;
  company: { name: string; taxId: string | null };
  tiSigner: { name: string; jobTitle: string | null } | null;
  person: { name: string; documentNumber: string } | null;
};

const cell = "border border-slate-800 px-2 py-1 align-top";
const head = "border border-slate-800 bg-slate-200 px-2 py-1 text-center font-bold";

function Row({ k, v }: { k: string; v: string }) {
  return (
    <tr>
      <td className={`${cell} w-1/3 font-semibold`}>{k}</td>
      <td className={`${cell} whitespace-pre-wrap break-words`}>{v || "\u00a0"}</td>
    </tr>
  );
}

export function DocumentSheet({ doc, logo, tiSig, personSig }: { doc: SheetDoc; logo: string | null; tiSig: string | null; personSig: string | null }) {
  const meta = DOC_META[doc.type];
  const acta = doc.type === "ACTA_ENTREGA" ? (doc.data as ActaData) : null;
  const mant = doc.type === "MANTENIMIENTO" ? (doc.data as MantData) : null;
  const signedDay = doc.tiSignedAt ? fdt.format(doc.tiSignedAt) : "";
  return (
    <div className="relative mx-auto max-w-[210mm] bg-white p-6 text-[12px] leading-snug text-slate-900 print:p-0">
      {doc.status === "ANULADO" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-30 text-7xl font-black tracking-widest text-red-600/25">ANULADO</span>
        </div>
      )}
      {doc.status === "BORRADOR" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-30 text-7xl font-black tracking-widest text-slate-400/30">BORRADOR</span>
        </div>
      )}
      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className={`${cell} w-1/4 text-center align-middle`} rowSpan={2}>
              {logo ? <img src={logo} alt={doc.company.name} className="mx-auto max-h-20 max-w-full" /> : <strong>{doc.company.name}</strong>}
            </td>
            <td className={`${cell} text-center align-middle text-sm font-bold`} colSpan={3}>{meta.title}</td>
            <td className={`${cell} w-1/5 text-center align-middle font-bold`} rowSpan={2}>SISTEMA<br />INTEGRAL HSEQ</td>
          </tr>
          <tr>
            <td className={`${cell} text-center`}>Versión: {meta.version}</td>
            <td className={`${cell} text-center`}>Código: {meta.code}</td>
            <td className={`${cell} text-center`}>Fecha: {meta.date}</td>
          </tr>
        </tbody>
      </table>

      <div className="mt-2 flex justify-between text-[11px]">
        <span>{doc.company.name}{doc.company.taxId ? ` · NIT ${doc.company.taxId}` : ""}</span>
        <strong>{docNumber(doc.type, doc.number)}</strong>
      </div>

      <table className="mt-2 w-full border-collapse">
        <tbody>
          <tr><td className={head} colSpan={2}>DESCRIPCIÓN DEL FORMATO</td></tr>
          <tr>
            <td className={cell} colSpan={2}>
              {acta
                ? "Este documento es un formato estándar para registrar la entrega y recepción de dispositivos electrónicos y otros elementos diversos entre dos partes."
                : "El formato de registro y seguimiento de mantenimiento de equipos de cómputo es una herramienta estructurada que permite documentar de manera clara y organizada todas las actividades de mantenimiento realizadas en los equipos tecnológicos de la empresa."}
            </td>
          </tr>
          <tr><td className={head} colSpan={2}>OBJETIVO</td></tr>
          <tr>
            <td className={cell} colSpan={2}>
              {acta
                ? "Su objetivo es garantizar la transparencia, responsabilidad y seguimiento de los bienes entregados."
                : "Identificar tendencias o patrones en los problemas del equipo. Planificar futuras necesidades de mantenimiento o reemplazo de equipos."}
            </td>
          </tr>
          <tr><td className={head}>CAMPO</td><td className={head}>DATOS A COMPLETAR</td></tr>
          {acta && (
            <>
              <Row k="Ficha de entrega:" v={fday(acta.fecha)} />
              <Row k="Usuario:" v={[acta.usuario, acta.cargo].filter(Boolean).join(" · ")} />
              <Row k="Área:" v={acta.area} />
              <Row k="Host Name:" v={acta.hostname} />
            </>
          )}
          {mant && (
            <>
              <Row k="Fecha de solicitud:" v={fday(mant.fechaSolicitud)} />
              <Row k="Fecha de realización:" v={fday(mant.fechaRealizacion)} />
              <Row k="Solicitante:" v={mant.solicitante} />
              <Row k="Área:" v={mant.area} />
              <Row k="Cargo:" v={mant.cargo} />
              <Row k="Host Name:" v={mant.hostname} />
              <Row k="Modelo:" v={mant.modelo} />
              <Row k="Número de serie:" v={mant.serie} />
              <Row k="Tipo de mantenimiento:" v={MAINT_KIND_LABEL[mant.tipo]} />
              <Row k="Dispositivos retirados e instalados:" v={mant.dispositivos} />
              <Row k="Software instalado:" v={mant.software} />
              <Row k="Observaciones:" v={mant.observaciones} />
            </>
          )}
        </tbody>
      </table>

      {acta && (
        <>
          <table className="mt-2 w-full border-collapse">
            <thead>
              <tr>
                <th className={`${head} w-8`}>N.º</th>
                <th className={head}>SERIAL</th>
                <th className={head}>DESCRIPCIÓN</th>
                <th className={`${head} w-16`}>CANTIDAD</th>
                <th className={head}>OBSERVACIÓN</th>
              </tr>
            </thead>
            <tbody>
              {acta.items.map((it, i) => (
                <tr key={i}>
                  <td className={`${cell} text-center`}>{i + 1}</td>
                  <td className={`${cell} break-all`}>{it.serial}</td>
                  <td className={cell}>{it.descripcion}</td>
                  <td className={`${cell} text-center`}>{it.cantidad}</td>
                  <td className={cell}>{it.observacion}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`${cell} mt-2 border`}>
            ¿SE ENTREGARON ELEMENTOS PARA DEVOLUCIÓN A CORTO PLAZO?&nbsp;&nbsp; SI <strong>{acta.devolucionCortoPlazo === "SI" ? "[ X ]" : "[   ]"}</strong>&nbsp;&nbsp; NO{" "}
            <strong>{acta.devolucionCortoPlazo === "NO" ? "[ X ]" : "[   ]"}</strong>
          </p>
          <table className="mt-2 w-full border-collapse">
            <tbody>
              <tr><td className={head}>OBSERVACIONES</td></tr>
              <tr><td className={`${cell} h-20 whitespace-pre-wrap break-words`}>{acta.observaciones}</td></tr>
            </tbody>
          </table>
        </>
      )}

      <table className="mt-4 w-full border-collapse">
        <tbody>
          <tr>
            <td className={`${cell} w-1/2`}>
              <p className="font-semibold">{acta ? "Recibe (usuario):" : "Solicitante:"}</p>
              <div className="flex h-20 items-center justify-center">{personSig ? <img src={personSig} alt="Firma de la persona" className="max-h-20" /> : <span className="text-slate-400">Pendiente de firma</span>}</div>
              <p className="border-t border-slate-500 pt-1">{doc.person?.name ?? "—"}{doc.person ? ` · C.C. ${doc.person.documentNumber}` : ""}</p>
              {doc.personSignedAt && <p className="text-[10px] text-slate-600">Firmado electrónicamente el {fdt.format(doc.personSignedAt)}</p>}
            </td>
            <td className={`${cell} w-1/2`}>
              <p className="font-semibold">Autorización del Departamento de TI:</p>
              <div className="flex h-20 items-center justify-center">{tiSig ? <img src={tiSig} alt="Firma de TI" className="max-h-20" /> : <span className="text-slate-400">Pendiente de firma</span>}</div>
              <p className="border-t border-slate-500 pt-1">{doc.tiSigner ? `${doc.tiSigner.name}${doc.tiSigner.jobTitle ? ` · ${doc.tiSigner.jobTitle}` : ""}` : "—"}</p>
              {signedDay && <p className="text-[10px] text-slate-600">Firmado electrónicamente el {signedDay}</p>}
            </td>
          </tr>
        </tbody>
      </table>

      <p className="mt-3 text-center font-bold">COPIA CONTROLADA</p>
      {acta && (
        <p className="mt-1 text-[10px] text-slate-600">
          Este formato es adaptable según las necesidades de la organización, con el fin de certificar las entregas realizadas de los elementos electrónicos. Es importante que ambas partes conserven una copia del acta para futuras referencias, seguimiento o auditorías.
        </p>
      )}
      {doc.contentHash && (
        <p className="mt-2 break-all text-[9px] text-slate-500">
          Huella del contenido firmado (SHA-256): {doc.contentHash}. Documento generado y firmado en Helpdesk IT; cualquier cambio posterior invalida las firmas.
        </p>
      )}
      {doc.status === "ANULADO" && doc.voidReason && (
        <p className="mt-2 text-[11px] font-semibold text-red-700">Anulado{doc.voidedAt ? ` el ${fdt.format(doc.voidedAt)}` : ""}: {doc.voidReason}</p>
      )}
    </div>
  );
}
