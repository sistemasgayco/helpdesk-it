"use server";
// Actas de entrega, informes de mantenimiento y firmas digitales.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { isStaff, requireUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/auth/actions";
import type { Prisma } from "@/generated/prisma/client";
import { notify } from "@/lib/notify/notify";
import { contentHash, normalizeLogo, normalizeSignature } from "./signature";
import { DOC_META, MAX_ITEMS, docNumber, parseDocType, type ActaData, type ActaItem, type MantData } from "./labels";

function str(fd: FormData, name: string, max = 200): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

async function requireStaff() {
  const s = await requireUser();
  if (!isStaff(s.user.role)) redirect("/panel?sin-permiso=1");
  return s.user;
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
const validDay = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(`${v}T12:00:00-05:00`).getTime()) ? v : null);
const dayDate = (v: string) => new Date(`${v}T12:00:00-05:00`);

// --- Firma de cada persona -------------------------------------------------------------

/** Imagen de la firma: dibujada en pantalla (data URL PNG) o subida como archivo. */
async function signatureBytes(fd: FormData): Promise<Buffer> {
  const drawn = str(fd, "signatureData", 2_000_000);
  if (drawn.startsWith("data:image/png;base64,")) return Buffer.from(drawn.slice(22), "base64");
  const f = fd.get("signatureFile");
  if (f && typeof f === "object" && "arrayBuffer" in f && f.size > 0) return Buffer.from(await f.arrayBuffer());
  return Buffer.alloc(0);
}

/** Guarda la firma de la persona. Una vez guardada no la puede cambiar ella misma: TI la borra si hace falta. */
export async function saveSignatureAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const me = await db.user.findUnique({ where: { id: s.user.id }, select: { signatureAt: true } });
  if (me?.signatureAt) return { error: "Ya tiene una firma registrada. Para cambiarla, pídalo al área de Sistemas." };
  if (fd.get("confirm") !== "on") return { error: "Confirme que esta es su firma." };
  const r = await normalizeSignature(await signatureBytes(fd));
  if ("error" in r) return r;
  await db.user.update({ where: { id: s.user.id }, data: { signaturePng: new Uint8Array(r.png), signatureAt: new Date() } });
  await audit({ action: "signature.saved", actorId: s.user.id, targetId: s.user.id });
  revalidatePath("/cuenta");
  const back = str(fd, "back", 200);
  if (back.startsWith("/documentos/")) redirect(back);
  return { ok: "Firma guardada." };
}

/** TI borra la firma de una persona para que registre una nueva (los documentos ya firmados no cambian). */
export async function clearSignatureAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  if (s.user.role !== "ADMINISTRADOR") return { error: "Solo un administrador puede borrar firmas." };
  const userId = str(fd, "userId", 40);
  await db.user.update({ where: { id: userId }, data: { signaturePng: null, signatureAt: null } });
  await audit({ action: "signature.cleared", actorId: s.user.id, targetId: userId });
  revalidatePath("/admin/usuarios");
  return { ok: "Firma borrada: la persona puede registrar una nueva desde «Mi cuenta»." };
}

/** Logo de la empresa para el encabezado de los formatos. */
export async function setCompanyLogoAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  if (s.user.role !== "ADMINISTRADOR") return { error: "Solo un administrador puede cambiar el logo." };
  const companyId = str(fd, "companyId", 40);
  const f = fd.get("logo");
  const buf = f && typeof f === "object" && "arrayBuffer" in f ? Buffer.from(await f.arrayBuffer()) : Buffer.alloc(0);
  const r = await normalizeLogo(buf);
  if ("error" in r) return r;
  await db.company.update({ where: { id: companyId }, data: { logoPng: new Uint8Array(r.png) } });
  await audit({ action: "company.updated", actorId: s.user.id, companyId, detail: { logo: true } });
  revalidatePath("/admin/empresas");
  return { ok: "Logo actualizado." };
}

// --- Documentos ------------------------------------------------------------------------

/** Marca y modelo sin repetir la marca ("HP" + "HP ProBook" → "HP ProBook"). */
const brandModel = (a: { brand: string | null; model: string | null }) =>
  a.brand && a.model?.toLowerCase().startsWith(a.brand.toLowerCase()) ? a.model : [a.brand, a.model].filter(Boolean).join(" ");
const label = (a: { type: string; brand: string | null; model: string | null }) => [a.type, brandModel(a)].filter(Boolean).join(" ");

/** Crea un borrador del formato para un equipo, con los datos que ya conoce el sistema. */
export async function createDocumentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const type = parseDocType(str(fd, "type", 20));
  if (!type) return { error: "Tipo de documento no válido." };
  const asset = await db.asset.findFirst({
    where: { id: str(fd, "assetId", 40), company: { active: true } },
    include: {
      area: { select: { name: true } },
      assignedTo: { select: { id: true, name: true, jobTitle: true, area: { select: { name: true } } } },
      components: { orderBy: [{ type: "asc" }, { assetTag: "asc" }], select: { assetTag: true, type: true, brand: true, model: true, serialNumber: true } },
    },
  });
  if (!asset) return { error: "Elemento no encontrado." };
  if (asset.parentId) return { error: "Los documentos se hacen sobre el equipo principal, no sobre sus elementos." };
  const kind = "PREVENTIVO"; // el informe IT-F-04 se usa para el mantenimiento preventivo semestral
  const p = asset.assignedTo;
  const area = asset.area?.name ?? p?.area?.name ?? "";
  const data: ActaData | MantData =
    type === "ACTA_ENTREGA"
      ? {
          fecha: today(), usuario: p?.name ?? "", cargo: p?.jobTitle ?? "", area, hostname: asset.hostname ?? asset.assetTag,
          items: [asset, ...asset.components].map((c) => ({ serial: c.serialNumber ?? "", descripcion: `${label(c)} (${c.assetTag})`, cantidad: 1, observacion: "" })),
          devolucionCortoPlazo: "NO", observaciones: "",
        }
      : {
          fechaSolicitud: today(), fechaRealizacion: today(), solicitante: p?.name ?? "", area, cargo: p?.jobTitle ?? "",
          hostname: asset.hostname ?? asset.assetTag, modelo: brandModel(asset), serie: asset.serialNumber ?? "",
          tipo: kind, dispositivos: "", software: "", observaciones: "",
        };
  let docId = "";
  for (let attempt = 0; attempt < 3 && !docId; attempt++) {
    try {
      docId = await db.$transaction(async (tx) => {
        const last = await tx.assetDocument.aggregate({ where: { type }, _max: { number: true } });
        const d = await tx.assetDocument.create({
          data: {
            type, number: (last._max.number ?? 0) + 1, companyId: asset.companyId, assetId: asset.id, personId: p?.id ?? null, createdById: user.id,
            data: data as unknown as Prisma.InputJsonValue,
            maintenanceKind: type === "MANTENIMIENTO" ? kind : null,
            performedAt: type === "MANTENIMIENTO" ? dayDate(today()) : null,
          },
        });
        return d.id;
      });
    } catch (e) {
      if (!(e instanceof Error && /Unique constraint|P2002/.test(e.message))) throw e;
    }
  }
  if (!docId) return { error: "No se pudo asignar el consecutivo. Intente de nuevo." };
  await audit({ action: "document.created", actorId: user.id, companyId: asset.companyId, targetId: docId, detail: { type, assetId: asset.id } });
  redirect(`/documentos/${docId}`);
}

function readItems(fd: FormData): ActaItem[] {
  const serial = fd.getAll("itemSerial"), desc = fd.getAll("itemDesc"), qty = fd.getAll("itemQty"), obs = fd.getAll("itemObs");
  const out: ActaItem[] = [];
  for (let i = 0; i < desc.length && out.length < MAX_ITEMS; i++) {
    const d = String(desc[i] ?? "").trim().slice(0, 200);
    if (!d) continue;
    const q = Math.round(Number(qty[i]));
    out.push({ serial: String(serial[i] ?? "").trim().slice(0, 80), descripcion: d, cantidad: Number.isFinite(q) && q > 0 && q < 1000 ? q : 1, observacion: String(obs[i] ?? "").trim().slice(0, 200) });
  }
  return out;
}

/** Guarda los cambios de un borrador. Después de la firma de TI ya no se puede editar. */
export async function updateDocumentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const doc = await db.assetDocument.findUnique({ where: { id: str(fd, "docId", 40) } });
  if (!doc) return { error: "Documento no encontrado." };
  if (doc.status !== "BORRADOR") return { error: "El documento ya fue firmado: no se puede modificar. Si hay un error, anúlelo y haga uno nuevo." };
  const personId = str(fd, "personId", 40) || null;
  const person = personId
    ? await db.user.findFirst({
        where: { id: personId, active: true, OR: [{ role: { in: ["TECNICO", "ADMINISTRADOR"] } }, { memberships: { some: { companyId: doc.companyId } } }] },
        select: { id: true, name: true },
      })
    : null;
  if (personId && !person) return { error: "Esa persona no pertenece a la empresa del equipo." };
  let data: ActaData | MantData;
  let performedAt: Date | null = null;
  let kind: string | null = null;
  if (doc.type === "ACTA_ENTREGA") {
    const fecha = validDay(str(fd, "fecha", 10));
    if (!fecha) return { error: "Fecha no válida." };
    const items = readItems(fd);
    if (items.length === 0) return { error: "Agregue al menos un elemento entregado." };
    const dev = str(fd, "devolucionCortoPlazo", 2);
    data = {
      fecha, usuario: person?.name ?? str(fd, "usuario", 120), cargo: str(fd, "cargo", 120), area: str(fd, "area", 120), hostname: str(fd, "hostname", 63),
      items, devolucionCortoPlazo: dev === "SI" || dev === "NO" ? dev : "", observaciones: str(fd, "observaciones", 3000),
    };
  } else {
    const fs = validDay(str(fd, "fechaSolicitud", 10)), fr = validDay(str(fd, "fechaRealizacion", 10));
    if (!fs || !fr) return { error: "Fecha no válida." };
    const tipo = str(fd, "tipo", 20) === "CORRECTIVO" ? "CORRECTIVO" : "PREVENTIVO";
    data = {
      fechaSolicitud: fs, fechaRealizacion: fr, solicitante: person?.name ?? str(fd, "solicitante", 120), area: str(fd, "area", 120), cargo: str(fd, "cargo", 120),
      hostname: str(fd, "hostname", 63), modelo: str(fd, "modelo", 120), serie: str(fd, "serie", 80), tipo,
      dispositivos: str(fd, "dispositivos", 3000), software: str(fd, "software", 3000), observaciones: str(fd, "observaciones", 3000),
    };
    performedAt = dayDate(fr);
    kind = tipo;
  }
  await db.assetDocument.update({
    where: { id: doc.id },
    data: { personId: person?.id ?? null, data: data as unknown as Prisma.InputJsonValue, ...(doc.type === "MANTENIMIENTO" ? { performedAt, maintenanceKind: kind } : {}) },
  });
  await audit({ action: "document.updated", actorId: user.id, companyId: doc.companyId, targetId: doc.id });
  revalidatePath(`/documentos/${doc.id}`);
  return { ok: "Cambios guardados." };
}

/** TI firma: el contenido queda congelado (se guarda su huella) y se le pide la firma a la persona. */
export async function signAsTiAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const doc = await db.assetDocument.findUnique({ where: { id: str(fd, "docId", 40) } });
  if (!doc) return { error: "Documento no encontrado." };
  if (doc.status !== "BORRADOR") return { error: "Este documento ya tiene la firma de TI." };
  if (!doc.personId) return { error: "Elija primero la persona que recibe o solicita, y guarde." };
  const me = await db.user.findUnique({ where: { id: user.id }, select: { signaturePng: true } });
  if (!me?.signaturePng) return { error: "Primero registre su firma en «Mi cuenta»." };
  const hash = contentHash(doc);
  const { count } = await db.assetDocument.updateMany({
    where: { id: doc.id, status: "BORRADOR", updatedAt: doc.updatedAt },
    data: { status: "PENDIENTE_FIRMA", contentHash: hash, tiSignerId: user.id, tiSignedAt: new Date(), tiSignature: me.signaturePng },
  });
  if (!count) return { error: "El documento cambió mientras lo firmaba. Revise y vuelva a firmar." };
  await audit({ action: "document.signed", actorId: user.id, companyId: doc.companyId, targetId: doc.id, detail: { as: "TI", hash } });
  await notify([doc.personId], {
    title: `Tiene un documento por firmar: ${DOC_META[doc.type].short}`,
    body: `${docNumber(doc.type, doc.number)}. Revíselo y fírmelo en la plataforma.`,
    link: `/documentos/${doc.id}`,
  }, user.id);
  revalidatePath(`/documentos/${doc.id}`);
  return { ok: "Firmado por TI. Se le pidió la firma a la persona." };
}

/** La persona firma el documento que TI ya firmó. Se verifica que el contenido no haya cambiado. */
export async function signAsPersonAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const s = await requireUser();
  const doc = await db.assetDocument.findUnique({ where: { id: str(fd, "docId", 40) } });
  if (!doc || doc.personId !== s.user.id) return { error: "Documento no encontrado." };
  if (doc.status !== "PENDIENTE_FIRMA") return { error: doc.status === "FIRMADO" ? "Ya firmó este documento." : "Este documento no está pendiente de su firma." };
  if (fd.get("confirm") !== "on") return { error: "Confirme que revisó el documento." };
  if (!doc.contentHash || contentHash(doc) !== doc.contentHash) return { error: "El contenido no coincide con el que firmó TI. Avise al área de Sistemas." };
  const me = await db.user.findUnique({ where: { id: s.user.id }, select: { signaturePng: true } });
  if (!me?.signaturePng) return { error: "Primero registre su firma." };
  const { count } = await db.assetDocument.updateMany({
    where: { id: doc.id, status: "PENDIENTE_FIRMA" },
    data: { status: "FIRMADO", personSignedAt: new Date(), personSignature: me.signaturePng },
  });
  if (!count) return { error: "El documento cambió de estado. Recargue la página." };
  await audit({ action: "document.signed", actorId: s.user.id, companyId: doc.companyId, targetId: doc.id, detail: { as: "persona", hash: doc.contentHash } });
  await notify([doc.tiSignerId, doc.createdById], {
    title: `Documento firmado: ${DOC_META[doc.type].short}`,
    body: `${s.user.name} firmó el ${docNumber(doc.type, doc.number)}.`,
    link: `/documentos/${doc.id}`,
  }, s.user.id);
  revalidatePath(`/documentos/${doc.id}`);
  return { ok: "Documento firmado. Gracias." };
}

/** Anula un documento (no se borra). Sirve para corregir errores: luego se hace uno nuevo. */
export async function voidDocumentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const doc = await db.assetDocument.findUnique({ where: { id: str(fd, "docId", 40) } });
  if (!doc) return { error: "Documento no encontrado." };
  if (doc.status === "ANULADO") return { error: "Ya está anulado." };
  const reason = str(fd, "reason", 500);
  if (reason.length < 5) return { error: "Escriba el motivo de la anulación." };
  await db.assetDocument.update({ where: { id: doc.id }, data: { status: "ANULADO", voidedAt: new Date(), voidReason: reason } });
  await audit({ action: "document.voided", actorId: user.id, companyId: doc.companyId, targetId: doc.id, detail: { reason, was: doc.status } });
  if (doc.status === "PENDIENTE_FIRMA") {
    await notify([doc.personId], { title: `Documento anulado: ${DOC_META[doc.type].short}`, body: `${docNumber(doc.type, doc.number)}: ${reason}`, link: `/documentos/${doc.id}` }, user.id);
  }
  revalidatePath(`/documentos/${doc.id}`);
  return { ok: "Documento anulado." };
}

