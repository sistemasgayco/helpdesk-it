import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/dal";
import { changePasswordAction, regenerateRecoveryCodesAction, revokeOtherSessionsAction } from "@/lib/auth/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PasswordFields } from "@/components/password-fields";
import { Alert, Button, Card, Field } from "@/components/ui";

export const metadata = { title: "Mi cuenta · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });

export default async function AccountPage(props: PageProps<"/cuenta">) {
  const s = await requireUser();
  const sp = await props.searchParams;
  const [sessions, remainingCodes] = await Promise.all([
    db.session.findMany({
      where: { userId: s.userId, stage: "ACTIVE", expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true, userAgent: true, ip: true, createdAt: true, lastSeenAt: true },
    }),
    db.mfaRecoveryCode.count({ where: { userId: s.userId, usedAt: null } }),
  ]);

  return (
    <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
      <div className="lg:col-span-2">
        <h1 className="text-2xl font-bold">Mi cuenta</h1>
        <p className="text-slate-600">{s.user.name} · Doc. {s.user.documentNumber} · {s.user.email}</p>
      </div>

      <Card>
        <h2 className="mb-4 font-semibold">Cambiar contraseña</h2>
        <ActionForm action={changePasswordAction}>
          <PasswordFields />
          <SubmitButton>Guardar contraseña</SubmitButton>
        </ActionForm>
      </Card>

      <div className="space-y-6">
        <Card>
          <h2 className="font-semibold">Verificación en dos pasos</h2>
          <p className="mt-1 text-sm text-slate-600">
            Activa. Le quedan <strong>{remainingCodes}</strong> códigos de recuperación sin usar.
          </p>
          <ActionForm action={regenerateRecoveryCodesAction} className="mt-4 space-y-3">
            <Field label="Código actual de su app" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={10} />
            <SubmitButton variant="secondary">Generar códigos nuevos</SubmitButton>
          </ActionForm>
          <p className="mt-2 text-xs text-slate-500">Los códigos anteriores dejarán de funcionar.</p>
        </Card>

        <Card>
          <h2 className="font-semibold">Sesiones abiertas</h2>
          {sp.sesiones && <div className="mt-3"><Alert kind="success">Se cerraron las demás sesiones.</Alert></div>}
          <ul className="mt-3 divide-y text-sm">
            {sessions.map((x) => (
              <li key={x.id} className="py-2">
                <p className="truncate text-slate-800">{x.userAgent ?? "Navegador desconocido"}</p>
                <p className="text-xs text-slate-500">
                  {x.id === s.id ? "Esta sesión · " : ""}Inicio {fmt.format(x.createdAt)} · última actividad {fmt.format(x.lastSeenAt)}
                  {x.ip ? ` · ${x.ip}` : ""}
                </p>
              </li>
            ))}
          </ul>
          {sessions.length > 1 && (
            <form action={revokeOtherSessionsAction} className="mt-3">
              <Button type="submit" variant="secondary">Cerrar las demás sesiones</Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
