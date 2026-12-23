import { requireAdmin } from "@/lib/auth/dal";
import { getLockMinutes, LOCK_MINUTES, MAX_PER_KEY } from "@/lib/auth/rate-limit";
import { saveLoginLockAction } from "@/lib/admin/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field } from "@/components/ui";

export const metadata = { title: "Seguridad de acceso · Helpdesk IT" };

export default async function SecurityPage() {
  await requireAdmin();
  const minutes = await getLockMinutes();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Seguridad de acceso</h1>
        <p className="text-slate-600">Qué pasa cuando alguien falla varias veces al iniciar sesión.</p>
      </div>
      <Card className="max-w-xl">
        <ActionForm action={saveLoginLockAction}>
          <Field
            key={minutes}
            label="Tiempo de espera por intentos fallidos (minutos)"
            name="minutes"
            type="number"
            inputMode="numeric"
            min={LOCK_MINUTES.min}
            max={LOCK_MINUTES.max}
            step={1}
            required
            defaultValue={minutes}
            hint={`Entre ${LOCK_MINUTES.min} y ${LOCK_MINUTES.max} minutos (24 horas).`}
          />
          <SubmitButton>Guardar</SubmitButton>
        </ActionForm>
        <p className="mt-4 text-sm text-slate-600">
          Tras {MAX_PER_KEY} fallos seguidos de contraseña o de código, la cuenta debe esperar este tiempo, contado desde el último fallo. El cambio aplica de inmediato, también a quien ya esté esperando. Para quitar el bloqueo a una sola persona, use «Desbloquear» en Usuarios.
        </p>
      </Card>
    </div>
  );
}
