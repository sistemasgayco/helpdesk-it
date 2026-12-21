// Formulario para registrar la firma: dibujarla o subir una imagen.
import { ActionForm, SubmitButton } from "@/components/action-form";
import { SignaturePad } from "@/components/signature-pad";
import { saveSignatureAction } from "@/lib/documents/actions";

export function SignatureForm({ back }: { back?: string }) {
  return (
    <ActionForm action={saveSignatureAction} className="space-y-3">
      {back && <input type="hidden" name="back" value={back} />}
      <SignaturePad />
      <label className="block text-sm">
        <span className="text-slate-700">O suba una imagen de su firma (PNG o JPG, fondo blanco)</span>
        <input type="file" name="signatureFile" accept=".png,.jpg,.jpeg" className="mt-1 block w-full text-sm" />
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" className="mt-0.5 size-4" />
        <span>Confirmo que es mi firma y autorizo usarla para firmar electrónicamente actas e informes en esta plataforma. Después no podré cambiarla sin pedirlo a Sistemas.</span>
      </label>
      <SubmitButton>Guardar mi firma</SubmitButton>
    </ActionForm>
  );
}
