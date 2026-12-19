import "server-only";
// Capa de acceso: TODA página, Server Action o Route Handler protegido debe
// pasar por estas funciones. Nunca confíe en datos de empresa/rol del cliente.
import { cache } from "react";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getRawSession } from "./session";
import type { Role } from "@/generated/prisma/client";

export const ROLE_LABEL: Record<Role, string> = {
  USUARIO: "Usuario",
  TECNICO: "Técnico",
  ADMINISTRADOR: "Administrador",
};

/** Sesión completa (contraseña + MFA), o null. */
export async function getActiveSession() {
  const s = await getRawSession();
  return s && s.stage === "ACTIVE" ? s : null;
}

export async function requireUser(opts?: { allowMustChangePassword?: boolean }) {
  const s = await getActiveSession();
  if (!s) redirect("/login");
  if (s.user.mustChangePassword && !opts?.allowMustChangePassword) redirect("/cambiar-contrasena");
  return s;
}

/** true para el personal de TI (técnicos y administradores): ven todas las empresas. */
export function isStaff(role: Role): boolean {
  return role === "TECNICO" || role === "ADMINISTRADOR";
}

/**
 * ¿Puede este usuario trabajar en esa empresa? El personal de TI puede en
 * cualquier empresa activa; un usuario final solo en las que pertenece.
 */
export async function canAccessCompany(user: { id: string; role: Role }, companyId: string) {
  const company = await db.company.findUnique({ where: { id: companyId }, select: { id: true, name: true, active: true } });
  if (!company?.active) return null;
  if (isStaff(user.role)) return company;
  const m = await db.membership.findUnique({ where: { userId_companyId: { userId: user.id, companyId } } });
  return m ? company : null;
}

/** Empresas que puede ver el usuario. */
export async function accessibleCompanies(user: { id: string; role: Role }) {
  return db.company.findMany({
    where: { active: true, ...(isStaff(user.role) ? {} : { memberships: { some: { userId: user.id } } }) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

/** Empresa activa de la sesión, comprobando el acceso en cada petición. */
export const getCompanyContext = cache(async () => {
  const s = await getActiveSession();
  if (!s?.activeCompanyId) return null;
  const company = await canAccessCompany(s.user, s.activeCompanyId);
  if (!company) return null;
  return { session: s, user: s.user, company, role: s.user.role };
});

export type CompanyContext = NonNullable<Awaited<ReturnType<typeof getCompanyContext>>>;

export async function requireCompany(): Promise<CompanyContext> {
  await requireUser();
  const ctx = await getCompanyContext();
  if (!ctx) redirect("/empresa");
  return ctx;
}

export async function requireRole(...roles: Role[]): Promise<CompanyContext> {
  const ctx = await requireCompany();
  if (!roles.includes(ctx.role)) redirect("/panel?sin-permiso=1");
  return ctx;
}

/** Administrador de TI: no depende de la empresa elegida. */
export async function requireAdmin() {
  const s = await requireUser();
  if (s.user.role !== "ADMINISTRADOR") redirect("/panel?sin-permiso=1");
  return s;
}
