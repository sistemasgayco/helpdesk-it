import { db } from "@/lib/db";
import { requireRole, ROLE_LABEL } from "@/lib/auth/dal";
import {
  changeRoleAction,
  createOrAddUserAction,
  removeMemberAction,
  resetMfaAction,
  resetPasswordAction,
} from "@/lib/admin/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, Select } from "@/components/ui";

export const metadata = { title: "Usuarios · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });
const ROLES = ["USUARIO", "TECNICO", "ADMINISTRADOR"] as const;

export default async function UsersPage() {
  const ctx = await requireRole("ADMINISTRADOR");
  const members = await db.membership.findMany({
    where: { companyId: ctx.company.id },
    include: { user: { select: { id: true, name: true, documentNumber: true, email: true, active: true, mfaEnabled: true, lastLoginAt: true, mustChangePassword: true } } },
    orderBy: { user: { name: "asc" } },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Usuarios de {ctx.company.name}</h1>
        <p className="text-slate-600">Cree usuarios, asigne su rol y restablezca su acceso.</p>
      </div>

      <Card>
        <h2 className="mb-4 font-semibold">Agregar usuario</h2>
        <ActionForm action={createOrAddUserAction} className="grid gap-4 md:grid-cols-5 md:items-end">
          <Field label="Número de documento" name="document" required maxLength={40} />
          <Field label="Nombre completo" name="name" maxLength={120} />
          <Field label="Correo de contacto" name="email" type="email" maxLength={254} />
          <Select label="Rol" name="role" defaultValue="USUARIO">
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </Select>
          <SubmitButton>Agregar</SubmitButton>
        </ActionForm>
        <p className="mt-3 text-xs text-slate-500">
          Si el documento ya existe en la plataforma, la persona solo se agrega a esta empresa (no hace falta nombre ni correo). Si es nueva, se genera una contraseña temporal que el usuario debe cambiar al entrar. En su primer acceso también tendrá que activar la verificación en dos pasos.
        </p>
      </Card>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Usuario</th>
              <th className="px-4 py-3">Rol</th>
              <th className="px-4 py-3">Seguridad</th>
              <th className="px-4 py-3">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {members.map(({ user, role }) => {
              const self = user.id === ctx.user.id;
              return (
                <tr key={user.id} className="align-top">
                  <td className="px-4 py-3">
                    <p className="font-medium">{user.name}{self && " (usted)"}</p>
                    <p className="text-slate-500">Doc. {user.documentNumber} · {user.email}</p>
                    <p className="text-xs text-slate-400">Último acceso: {user.lastLoginAt ? fmt.format(user.lastLoginAt) : "nunca"}</p>
                  </td>
                  <td className="px-4 py-3">
                    {self ? (
                      ROLE_LABEL[role]
                    ) : (
                      <ActionForm action={changeRoleAction} className="flex flex-col gap-2">
                        <input type="hidden" name="userId" value={user.id} />
                        <Select name="role" defaultValue={role} aria-label="Rol">
                          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </Select>
                        <SubmitButton variant="secondary">Guardar rol</SubmitButton>
                      </ActionForm>
                    )}
                  </td>
                  <td className="space-x-1 space-y-1 px-4 py-3">
                    {user.mfaEnabled ? <Badge>MFA activo</Badge> : <Badge>MFA pendiente</Badge>}
                    {user.mustChangePassword && <Badge>Contraseña temporal</Badge>}
                    {!user.active && <Badge>Desactivado</Badge>}
                  </td>
                  <td className="px-4 py-3">
                    {!self && (
                      <div className="flex flex-col gap-2">
                        <ActionForm action={resetPasswordAction} className="space-y-2">
                          <input type="hidden" name="userId" value={user.id} />
                          <SubmitButton variant="secondary">Restablecer contraseña</SubmitButton>
                        </ActionForm>
                        <ActionForm action={resetMfaAction} className="space-y-2">
                          <input type="hidden" name="userId" value={user.id} />
                          <SubmitButton variant="secondary">Restablecer MFA</SubmitButton>
                        </ActionForm>
                        <ActionForm action={removeMemberAction} className="space-y-2">
                          <input type="hidden" name="userId" value={user.id} />
                          <SubmitButton variant="danger">Quitar de la empresa</SubmitButton>
                        </ActionForm>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
