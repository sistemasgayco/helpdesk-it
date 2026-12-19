import Link from "next/link";
import { redirect } from "next/navigation";
import { getRawSession } from "@/lib/auth/session";
import { verifyMfaAction } from "@/lib/auth/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AuthShell, Field } from "@/components/ui";

export const metadata = { title: "Verificación en dos pasos · Helpdesk IT" };

export default async function MfaPage() {
  const s = await getRawSession();
  if (!s) redirect("/login");
  if (s.stage === "ACTIVE") redirect("/panel");
  if (!s.user.mfaEnabled) redirect("/login/mfa/configurar");

  return (
    <AuthShell title="Verificación en dos pasos" subtitle="Escriba el código de 6 dígitos de su aplicación autenticadora.">
      <ActionForm action={verifyMfaAction}>
        <Field
          label="Código"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          maxLength={20}
          autoFocus
          hint="Si perdió el teléfono, escriba uno de sus códigos de recuperación (formato xxxxx-xxxxx)."
        />
        <SubmitButton className="w-full">Verificar</SubmitButton>
      </ActionForm>
      <p className="mt-4 text-center text-sm">
        <Link href="/login" className="text-blue-700 hover:underline">Volver</Link>
      </p>
    </AuthShell>
  );
}
