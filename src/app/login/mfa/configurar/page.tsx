import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { getRawSession } from "@/lib/auth/session";
import { setupMfaAction } from "@/lib/auth/actions";
import { decrypt, encrypt } from "@/lib/auth/crypto";
import { generateTotpSecret, otpauthUri } from "@/lib/auth/totp";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AuthShell, Field } from "@/components/ui";

export const metadata = { title: "Configurar verificación en dos pasos · Helpdesk IT" };

export default async function MfaSetupPage() {
  const s = await getRawSession();
  if (!s) redirect("/login");
  if (s.stage === "ACTIVE") redirect("/panel");
  if (s.user.mfaEnabled) redirect("/login/mfa");

  // El secreto se genera en el servidor y se guarda cifrado en la sesión pendiente.
  let secret: string;
  if (s.mfaPendingSecretEnc) {
    secret = decrypt(s.mfaPendingSecretEnc);
  } else {
    secret = generateTotpSecret();
    await db.session.update({ where: { id: s.id }, data: { mfaPendingSecretEnc: encrypt(secret) } });
  }
  const qr = await QRCode.toDataURL(otpauthUri(secret, s.user.documentNumber), { margin: 1, width: 220 });
  const grouped = secret.match(/.{1,4}/g)?.join(" ");

  return (
    <AuthShell
      title="Active la verificación en dos pasos"
      subtitle="Es obligatoria para todas las cuentas. Use Google Authenticator, Microsoft Authenticator u otra app compatible."
    >
      <ol className="mb-4 list-decimal space-y-2 pl-5 text-sm text-slate-700">
        <li>Abra la app autenticadora en su teléfono y escanee este código QR.</li>
        <li>Escriba abajo el código de 6 dígitos que le muestra la app.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="Código QR para la app autenticadora" width={220} height={220} className="mx-auto rounded-lg border" />
      <details className="mt-3 text-center text-xs text-slate-600">
        <summary className="cursor-pointer">¿No puede escanear? Ingrese la clave a mano</summary>
        <code className="mt-2 block break-all font-mono text-sm">{grouped}</code>
      </details>
      <ActionForm action={setupMfaAction} className="mt-5 space-y-4">
        <Field label="Código de 6 dígitos" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={10} autoFocus />
        <SubmitButton className="w-full">Activar y continuar</SubmitButton>
      </ActionForm>
    </AuthShell>
  );
}
