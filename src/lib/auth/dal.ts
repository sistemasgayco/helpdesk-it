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

/** Empresa activa de la sesión, comprobando membresía y que la empresa siga activa. */
export const getCompanyContext = cache(async () => {
  const s = await getActiveSession();
  if (!s?.activeCompanyId) return null;
  const membership = await db.membership.findUnique({
    where: { userId_companyId: { userId: s.userId, companyId: s.activeCompanyId } },
    include: { company: { select: { id: true, name: true, active: true } } },
  });
  if (!membership || !membership.company.active) return null;
  return { session: s, user: s.user, company: membership.company, role: membership.role };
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

export async function requirePlatformAdmin() {
  const s = await requireUser();
  if (!s.user.isPlatformAdmin) redirect("/panel?sin-permiso=1");
  return s;
}
