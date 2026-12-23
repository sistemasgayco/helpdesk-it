import { db } from "@/lib/db";
import { requireAdmin, ROLE_LABEL } from "@/lib/auth/dal";
import {
  addCompanyAction,
  changeRoleAction,
  createUserAction,
  deleteUserAction,
  removeCompanyAction,
  resetMfaAction,
  resetPasswordAction,
  sendWelcomeAction,
  sendWelcomeAllAction,
  toggleUserActiveAction,
  unlockUserAction,
  updateUserAction,
} from "@/lib/admin/actions";
import { lockedUsers } from "@/lib/auth/rate-limit";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Badge, Button, Card, Field, Select } from "@/components/ui";
import type { DeleteResult } from "@/lib/admin/delete-user";
import type { Prisma } from "@/generated/prisma/client";
import { assignAssetAction } from "@/lib/inventory/actions";
import { computersForUsers } from "@/lib/ocs/sync";
import { clearSignatureAction } from "@/lib/documents/actions";
import { OPEN_STATUSES } from "@/lib/tickets/labels";
import { mailConfigured } from "@/lib/notify/mail";
import { welcomePendingWhere } from "@/lib/admin/welcome";

export const metadata = { title: "Usuarios · Helpdesk IT" };

const fmt = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });
const ROLES = ["USUARIO", "TECNICO", "ADMINISTRADOR"] as const;

export default async function UsersPage(props: PageProps<"/admin/usuarios">) {
  const admin = await requireAdmin();
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const empresa = typeof sp.empresa === "string" ? sp.empresa.slice(0, 40) : "";

  // Resultado de la última eliminación (sale de la auditoría, no de la dirección).
  const deletedId = typeof sp.eliminado === "string" ? sp.eliminado.slice(0, 40) : "";
  const deletedLog = deletedId ? await db.auditLog.findFirst({ where: { action: "user.deleted", targetId: deletedId }, orderBy: { createdAt: "desc" }, select: { detail: true } }) : null;
  const deleted = deletedLog?.detail as DeleteResult | undefined;

  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { documentNumber: { contains: q.toUpperCase().replace(/[\s.-]/g, "") } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
    ...(empresa === "ti" ? { role: { in: ["TECNICO", "ADMINISTRADOR"] } } : empresa ? { memberships: { some: { companyId: empresa } } } : {}),
  };

  const [companies, users, directors, areas] = await Promise.all([
    db.company.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.user.findMany({
      where,
      orderBy: [{ role: "desc" }, { name: "asc" }],
      take: 300,
      select: {
        id: true, name: true, documentNumber: true, email: true, role: true, active: true,
        mfaEnabled: true, mustChangePassword: true, lastLoginAt: true, welcomeSentAt: true, signatureAt: true, jobTitle: true, canApprovePurchases: true, directorId: true, areaId: true, windowsUser: true,
        area: { select: { name: true } },
        director: { select: { name: true } },
        _count: { select: { assets: true, ticketsAssigned: { where: { status: { in: OPEN_STATUSES } } }, documentsReceived: { where: { status: "PENDIENTE_FIRMA" } } } },
        memberships: { select: { company: { select: { id: true, name: true } } }, orderBy: { company: { name: "asc" } } },
      },
    }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true, jobTitle: true }, orderBy: { name: "asc" } }),
    db.area.findMany({ where: { active: true, company: { active: true } }, select: { id: true, name: true, companyId: true, company: { select: { name: true } } }, orderBy: [{ company: { name: "asc" } }, { name: "asc" }] }),
  ]);

  const pendingWelcome = await db.user.groupBy({
    by: ["role"], where: { ...welcomePendingWhere, role: "USUARIO" }, _count: true,
  }).then((g) => g.reduce((n, x) => n + x._count, 0));
  const pendingByCompany = await Promise.all(
    companies.map(async (c) => ({ ...c, n: await db.user.count({ where: { ...welcomePendingWhere, role: "USUARIO", memberships: { some: { companyId: c.id } } } }) })),
  );
  const locked = await lockedUsers(users);
  const canMail = mailConfigured();

  // Equipos de OCS sin dueño cuyo TAG o usuario de Windows coincide con la persona.
  const suggested = await computersForUsers(
    users.filter((u) => u.active && u.role === "USUARIO").map((u) => ({ id: u.id, name: u.name, windowsUser: u.windowsUser, companyIds: u.memberships.map((m) => m.company.id) })),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Usuarios</h1>
        <p className="text-slate-600">
          Técnicos y administradores trabajan en <strong>todas</strong> las empresas. Los usuarios solo ven las empresas que les asigne.
        </p>
      </div>

      {deleted && (
        <Alert kind="success">
          Se eliminó a {deleted.name}.{" "}
          {deleted.kept ? "Tenía historial: sus registros se conservan con su nombre." : "No tenía historial: se borró por completo."}
          {deleted.assets > 0 && ` ${deleted.assets} elemento(s) quedaron sin asignar en el inventario.`}
          {deleted.tickets > 0 && ` ${deleted.tickets} ticket(s) abiertos se reasignaron a su grupo o quedaron sin responsable.`}
          {deleted.purchases > 0 && ` ${deleted.purchases} compra(s) que esperaban su aprobación pasaron a Gerencia.`}
        </Alert>
      )}

      <Card>
        <h2 className="mb-4 font-semibold">Crear usuario</h2>
        <ActionForm action={createUserAction}>
          <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
            <Field label="Número de documento" name="document" required maxLength={40} />
            <Field label="Nombre completo" name="name" required maxLength={120} />
            <Field label="Correo de contacto" name="email" type="email" required maxLength={254} />
            <Field label="Cargo" name="jobTitle" maxLength={120} placeholder="Ej.: Auxiliar contable" />
            <Select label="Rol" name="role" defaultValue="USUARIO">
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="canApprovePurchases" className="size-4" /> Gerencia: puede aprobar compras y repuestos
          </label>
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Empresas (solo para el rol Usuario)</legend>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
              {companies.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="companyIds" value={c.id} className="size-4" /> {c.name}
                </label>
              ))}
              {companies.length === 0 && <span className="text-sm text-slate-500">Primero cree una empresa en «Empresas».</span>}
            </div>
          </fieldset>
          <SubmitButton>Crear usuario</SubmitButton>
        </ActionForm>
        <p className="mt-3 text-xs text-slate-500">
          Se genera una contraseña temporal que la persona debe cambiar al entrar. En su primer acceso también activa la verificación en dos pasos.
        </p>
      </Card>

      {pendingWelcome > 0 && (
        <Card>
          <h2 className="font-semibold">Correo de bienvenida</h2>
          <p className="mt-1 text-sm text-slate-600">
            <strong>{pendingWelcome}</strong> usuario(s) todavía no tienen contraseña. El correo les lleva su usuario (el documento), una contraseña temporal que deben cambiar al entrar y cómo activar la verificación en dos pasos.
          </p>
          {canMail ? (
            <ActionForm action={sendWelcomeAllAction} className="mt-3 flex flex-wrap items-end gap-3">
              <div className="w-full sm:w-72">
                <Select label="A quiénes" name="companyId" defaultValue="">
                  <option value="">Todos los pendientes ({pendingWelcome})</option>
                  {pendingByCompany.filter((c) => c.n > 0).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.n})</option>)}
                </Select>
              </div>
              <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="confirm" className="size-4" /> Confirmo que quiero enviar los correos</label>
              <SubmitButton>Enviar correos de bienvenida</SubmitButton>
            </ActionForm>
          ) : (
            <p className="mt-2 text-sm text-amber-700">El correo no está configurado en el servidor.</p>
          )}
        </Card>
      )}

      <form className="flex flex-wrap items-end gap-3" method="get">
        <div className="w-full sm:w-64"><Field label="Buscar" name="q" defaultValue={q} placeholder="Nombre, documento o correo" /></div>
        <div className="w-full sm:w-64">
          <Select label="Mostrar" name="empresa" defaultValue={empresa}>
            <option value="">Todos</option>
            <option value="ti">Solo personal de TI</option>
            {companies.map((c) => <option key={c.id} value={c.id}>Usuarios de {c.name}</option>)}
          </Select>
        </div>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </form>

      <Card className="overflow-x-auto p-0 sm:p-0">
        <table className="rtable w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Persona</th>
              <th className="px-4 py-3">Rol</th>
              <th className="px-4 py-3">Empresas</th>
              <th className="px-4 py-3">Seguridad</th>
              <th className="px-4 py-3">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {users.map((u) => {
              const self = u.id === admin.userId;
              const staff = u.role !== "USUARIO";
              const missing = companies.filter((c) => !u.memberships.some((m) => m.company.id === c.id));
              return (
                <tr key={u.id} className={`align-top ${u.active ? "" : "bg-slate-50 text-slate-500"}`}>
                  <td data-label="Persona" className="px-4 py-3">
                    <p className="font-medium">{u.name}{self && " (usted)"}</p>
                    <p className="text-slate-500">Doc. {u.documentNumber}</p>
                    <p className="text-slate-500">{u.email}</p>
                    {u.jobTitle && <p className="text-slate-500">Cargo: {u.jobTitle}</p>}
                    {u.director && <p className="text-slate-500">Director de área: {u.director.name}</p>}
                    {u.area && <p className="text-slate-500">Área: {u.area.name}</p>}
                    {u._count.assets > 0 && <a href={`/inventario?persona=${u.id}`} className="text-xs text-blue-700 hover:underline">{u._count.assets} elemento(s) asignado(s)</a>}
                    {(suggested.get(u.id) ?? []).map((a) => (
                      <ActionForm key={a.id} action={assignAssetAction} className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2">
                        <input type="hidden" name="assetId" value={a.id} />
                        <input type="hidden" name="userId" value={u.id} />
                        <input type="hidden" name="note" value={`Sugerido por OCS (${a.why})`} />
                        <p className="text-xs">¿Es suyo el equipo <a href={`/inventario/${a.id}`} className="font-medium text-blue-700 hover:underline">{a.assetTag}</a>? <span className="text-slate-500">({a.why})</span></p>
                        <SubmitButton variant="secondary" className="mt-1">Asignarle este equipo</SubmitButton>
                      </ActionForm>
                    ))}
                    {u.signatureAt && (
                      <ActionForm action={clearSignatureAction} className="mt-1 flex flex-wrap items-center gap-2">
                        <input type="hidden" name="userId" value={u.id} />
                        <span className="text-xs text-slate-500">Firma registrada el {fmt.format(u.signatureAt)}</span>
                        <SubmitButton variant="secondary">Borrar firma</SubmitButton>
                      </ActionForm>
                    )}
                    <p className="text-xs text-slate-400">Último acceso: {u.lastLoginAt ? fmt.format(u.lastLoginAt) : "nunca"}</p>
                    {!u.lastLoginAt && u.active && (
                      <ActionForm action={sendWelcomeAction} className="mt-1 flex flex-wrap items-center gap-2">
                        <input type="hidden" name="userId" value={u.id} />
                        <span className="text-xs text-slate-500">{u.welcomeSentAt ? `Bienvenida enviada el ${fmt.format(u.welcomeSentAt)}` : "Aún sin bienvenida"}</span>
                        {canMail && <SubmitButton variant="secondary">{u.welcomeSentAt ? "Reenviar bienvenida" : "Enviar bienvenida"}</SubmitButton>}
                      </ActionForm>
                    )}
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs text-blue-700">Editar datos</summary>
                      <ActionForm action={updateUserAction} className="mt-2 w-64 space-y-2">
                        <input type="hidden" name="userId" value={u.id} />
                        <Field label="Documento" name="document" defaultValue={u.documentNumber} required maxLength={40} />
                        <Field label="Nombre" name="name" defaultValue={u.name} required maxLength={120} />
                        <Field label="Correo" name="email" type="email" defaultValue={u.email} required maxLength={254} />
                        <Field label="Cargo" name="jobTitle" defaultValue={u.jobTitle ?? ""} maxLength={120} />
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="canApprovePurchases" defaultChecked={u.canApprovePurchases} className="size-4" /> Gerencia: aprueba compras
                        </label>
                        {(() => {
                          const mine = staff ? areas : areas.filter((a) => u.memberships.some((m) => m.company.id === a.companyId));
                          return mine.length > 0 ? (
                            <Select label="Área" name="areaId" defaultValue={u.areaId ?? ""}>
                              <option value="">Sin área</option>
                              {mine.map((a) => <option key={a.id} value={a.id}>{a.company.name} · {a.name}</option>)}
                            </Select>
                          ) : null;
                        })()}
                        <Field label="Usuario de Windows / dominio" name="windowsUser" defaultValue={u.windowsUser ?? ""} maxLength={100} placeholder="Ej.: jgonzalez" hint="Para sugerir sus equipos de OCS" />
                        <Select label="Director de área (aprueba sus compras antes que Gerencia)" name="directorId" defaultValue={u.directorId ?? ""}>
                          <option value="">Sin director: va directo a Gerencia</option>
                          {directors.filter((d) => d.id !== u.id).map((d) => <option key={d.id} value={d.id}>{d.name}{d.jobTitle ? ` · ${d.jobTitle}` : ""}</option>)}
                        </Select>
                        <SubmitButton variant="secondary">Guardar datos</SubmitButton>
                      </ActionForm>
                    </details>
                  </td>
                  <td data-label="Rol" className="px-4 py-3">
                    {self ? ROLE_LABEL[u.role] : (
                      <ActionForm action={changeRoleAction} className="flex flex-col gap-2">
                        <input type="hidden" name="userId" value={u.id} />
                        <Select name="role" defaultValue={u.role} aria-label="Rol">
                          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </Select>
                        <SubmitButton variant="secondary">Guardar rol</SubmitButton>
                      </ActionForm>
                    )}
                  </td>
                  <td data-label="Empresas" className="px-4 py-3">
                    {staff ? (
                      <Badge>Todas las empresas</Badge>
                    ) : (
                      <div className="space-y-2">
                        {u.memberships.length === 0 && <p className="text-xs text-red-700">Sin empresa: no podrá trabajar.</p>}
                        {u.memberships.map(({ company }) => (
                          <ActionForm key={company.id} action={removeCompanyAction} className="flex items-center gap-2">
                            <input type="hidden" name="userId" value={u.id} />
                            <input type="hidden" name="companyId" value={company.id} />
                            <span>{company.name}</span>
                            <button type="submit" className="text-xs text-red-700 hover:underline" aria-label={`Quitar ${company.name}`}>quitar</button>
                          </ActionForm>
                        ))}
                        {missing.length > 0 && (
                          <ActionForm action={addCompanyAction} className="flex gap-2">
                            <input type="hidden" name="userId" value={u.id} />
                            <Select name="companyId" aria-label="Agregar empresa">
                              {missing.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </Select>
                            <SubmitButton variant="secondary">Agregar</SubmitButton>
                          </ActionForm>
                        )}
                      </div>
                    )}
                  </td>
                  <td data-label="Seguridad" className="space-x-1 space-y-1 px-4 py-3">
                    <Badge>{u.mfaEnabled ? "MFA activo" : "MFA pendiente"}</Badge>
                    {u.mustChangePassword && <Badge>Contraseña temporal</Badge>}
                    {u.canApprovePurchases && <Badge>Aprueba compras</Badge>}
                    {!u.active && <Badge>Desactivado</Badge>}
                    {/* El formulario queda siempre montado para que se vea el resultado al desbloquear. */}
                    <ActionForm action={unlockUserAction} className="space-y-2">
                      <input type="hidden" name="userId" value={u.id} />
                      {locked.has(u.id) && (
                        <>
                          <p className="text-xs font-medium text-red-700">Bloqueado por intentos fallidos: faltan {locked.get(u.id)} min</p>
                          <SubmitButton variant="secondary">Desbloquear</SubmitButton>
                        </>
                      )}
                    </ActionForm>
                  </td>
                  <td data-label="Acciones" className="px-4 py-3">
                    {!self && (
                      <div className="flex flex-col gap-2">
                        <ActionForm action={resetPasswordAction} className="space-y-2">
                          <input type="hidden" name="userId" value={u.id} />
                          <SubmitButton variant="secondary">Restablecer contraseña</SubmitButton>
                        </ActionForm>
                        <ActionForm action={resetMfaAction} className="space-y-2">
                          <input type="hidden" name="userId" value={u.id} />
                          <SubmitButton variant="secondary">Restablecer MFA</SubmitButton>
                        </ActionForm>
                        <ActionForm action={toggleUserActiveAction} className="space-y-2">
                          <input type="hidden" name="userId" value={u.id} />
                          <SubmitButton variant={u.active ? "danger" : "secondary"}>{u.active ? "Desactivar cuenta" : "Activar cuenta"}</SubmitButton>
                        </ActionForm>
                        <details>
                          <summary className="cursor-pointer text-sm text-red-700">Eliminar usuario</summary>
                          <ActionForm action={deleteUserAction} className="mt-2 max-w-64 space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-slate-700">
                            <input type="hidden" name="userId" value={u.id} />
                            <input type="hidden" name="q" value={q} />
                            <input type="hidden" name="empresa" value={empresa} />
                            <p>Pierde el acceso y sale de las listas. Si tiene tickets, compras o actas, esos registros se conservan con su nombre.</p>
                            {u._count.assets > 0 && <p><strong>{u._count.assets}</strong> elemento(s) a su nombre quedarán sin asignar.</p>}
                            {u._count.ticketsAssigned > 0 && <p><strong>{u._count.ticketsAssigned}</strong> ticket(s) abiertos que atiende pasarán a otro técnico de su grupo o quedarán sin responsable.</p>}
                            {u._count.documentsReceived > 0 && <p><strong>{u._count.documentsReceived}</strong> acta(s) esperan su firma y ya no podrá firmarlas.</p>}
                            <label className="flex items-start gap-2 font-medium"><input type="checkbox" name="confirm" className="mt-0.5 size-4" /> Confirmo que quiero eliminar a {u.name}</label>
                            <SubmitButton variant="danger">Eliminar</SubmitButton>
                          </ActionForm>
                        </details>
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
