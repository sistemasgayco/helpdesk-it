import { requireUser } from "@/lib/auth/dal";
import { changePasswordAction } from "@/lib/auth/actions";
import { AuthShell } from "@/components/ui";
import { PasswordFields } from "@/components/password-fields";
import { ActionForm, SubmitButton } from "@/components/action-form";

export const metadata = { title: "Cambiar contraseña · Helpdesk IT" };

export default async function ChangePasswordPage() {
  const s = await requireUser({ allowMustChangePassword: true });
  return (
    <AuthShell
      title="Cambie su contraseña"
      subtitle={s.user.mustChangePassword ? "Su contraseña es temporal. Elija una nueva para continuar." : undefined}
    >
      <ActionForm action={changePasswordAction}>
        <PasswordFields />
        <SubmitButton className="w-full">Guardar contraseña</SubmitButton>
      </ActionForm>
    </AuthShell>
  );
}
