import type { AssetStatus } from "@/generated/prisma/enums";
import { ASSET_STATUS_LABEL, ASSET_STATUS_STYLE, ASSET_TYPES } from "@/lib/inventory/labels";
import { Field } from "@/components/ui";

export function AssetStatusBadge({ status }: { status: AssetStatus }) {
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${ASSET_STATUS_STYLE[status]}`}>{ASSET_STATUS_LABEL[status]}</span>;
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

type Values = {
  assetTag?: string; type?: string; hostname?: string | null; brand?: string | null; model?: string | null; serialNumber?: string | null; location?: string | null;
  supplier?: string | null; purchaseDate?: Date | null; warrantyUntil?: Date | null; warrantyStart?: Date | null; invoiceNumber?: string | null; cost?: { toString(): string } | number | null; notes?: string | null;
};

/** Campos del elemento, compartidos por "registrar" y "editar". */
export function AssetFields({ v = {} }: { v?: Values }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Field label="Código de inventario / placa" name="assetTag" required maxLength={40} defaultValue={v.assetTag ?? ""} placeholder="Ej.: TG-PC-0001" />
        <Field label="Tipo" name="type" required maxLength={60} list="asset-types" defaultValue={v.type ?? ""} placeholder="Computador portátil" />
        <Field label="Marca" name="brand" maxLength={60} defaultValue={v.brand ?? ""} />
        <Field label="Modelo" name="model" maxLength={80} defaultValue={v.model ?? ""} />
        <Field label="Hostname (nombre del equipo)" name="hostname" maxLength={63} defaultValue={v.hostname ?? ""} placeholder="Solo computadores" />
        <Field label="Serial" name="serialNumber" maxLength={80} defaultValue={v.serialNumber ?? ""} />
        <Field label="Ubicación / sede" name="location" maxLength={120} defaultValue={v.location ?? ""} />
        <Field label="Proveedor" name="supplier" maxLength={120} defaultValue={v.supplier ?? ""} />
        <Field label="N.º de factura" name="invoiceNumber" maxLength={60} defaultValue={v.invoiceNumber ?? ""} />
        <Field label="Fecha de compra" name="purchaseDate" type="date" defaultValue={day(v.purchaseDate)} />
        <Field label="Inicio de garantía" name="warrantyStart" type="date" defaultValue={day(v.warrantyStart)} />
        <Field label="Fin de garantía" name="warrantyUntil" type="date" defaultValue={day(v.warrantyUntil)} hint="Se avisa a TI 30 días antes de que venza." />
        <Field label="Costo (COP)" name="cost" type="number" min={0} step="0.01" defaultValue={v.cost?.toString() ?? ""} />
      </div>
      <label className="block">
        <span className="text-sm font-medium text-slate-700">Notas</span>
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={v.notes ?? ""} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-base shadow-sm sm:text-sm" />
      </label>
      <datalist id="asset-types">{ASSET_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
    </>
  );
}
