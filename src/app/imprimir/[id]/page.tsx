import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/dal";
import { findVisibleDoc } from "@/lib/documents/access";
import { DOC_META, docNumber } from "@/lib/documents/labels";
import { pngDataUrl } from "@/lib/documents/signature";
import { DocumentSheet } from "@/components/document-sheet";
import { PrintButton } from "./print-button";

export const metadata = { title: "Imprimir documento · Helpdesk IT" };

/** Versión limpia del formato para imprimir o guardar en PDF desde el navegador. */
export default async function PrintPage(props: PageProps<"/imprimir/[id]">) {
  const s = await requireUser();
  const { id } = await props.params;
  if (!/^[a-z0-9]{20,40}$/.test(id)) notFound();
  const doc = await findVisibleDoc(s.user, id);
  if (!doc || doc.status === "BORRADOR") notFound();
  return (
    <div className="min-h-dvh bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-2 print:hidden">
        <span className="text-sm text-slate-600">{DOC_META[doc.type].short} · {docNumber(doc.type, doc.number)}</span>
        <PrintButton />
      </div>
      <div className="mx-auto max-w-[210mm] shadow print:shadow-none">
        <DocumentSheet doc={doc} logo={pngDataUrl(doc.company.logoPng)} tiSig={pngDataUrl(doc.tiSignature)} personSig={pngDataUrl(doc.personSignature)} />
      </div>
      <style>{"@page { size: A4; margin: 12mm; }"}</style>
    </div>
  );
}
