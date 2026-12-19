import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth/dal";
import { loginAction } from "@/lib/auth/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AuthShell, Field } from "@/components/ui";

export const metadata = { title: "Iniciar sesión · Helpdesk IT" };

export default async function LoginPage() {
  if (await getActiveSession()) redirect("/panel");
  return (
    <AuthShell title="Iniciar sesión" subtitle="Mesa de ayuda IT">
      <ActionForm action={loginAction}>
        <Field label="Número de documento" name="document" autoComplete="username" required maxLength={40} autoFocus hint="Sin puntos ni espacios." />
        <Field label="Contraseña" name="password" type="password" autoComplete="current-password" required maxLength={128} />
        <SubmitButton className="w-full">Continuar</SubmitButton>
      </ActionForm>
      <p className="mt-4 text-center text-xs text-slate-500">
        ¿Olvidó su contraseña? Pida al administrador de su empresa que la restablezca.
      </p>
    </AuthShell>
  );
}
