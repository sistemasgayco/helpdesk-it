"use server";
// Grupos de técnicos. Solo administradores.
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/dal";
import type { FormState } from "@/lib/auth/actions";

function str(fd: FormData, name: string, max = 200): string {
  const v = fd.get(name);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function done(msg: string): FormState {
  revalidatePath("/admin/grupos");
  revalidatePath("/admin/categorias");
  return { ok: msg };
}

export async function createGroupAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const name = str(fd, "name", 80);
  const description = str(fd, "description", 300) || null;
  if (name.length < 2) return { error: "Escriba el nombre del grupo." };
  if (await db.techGroup.findFirst({ where: { name: { equals: name, mode: "insensitive" } } })) return { error: "Ya existe un grupo con ese nombre." };
  const g = await db.techGroup.create({ data: { name, description } });
  await audit({ action: "group.created", actorId: admin.userId, targetId: g.id, detail: { name } });
  return done(`Grupo «${name}» creado. Ahora agréguele técnicos.`);
}

export async function updateGroupAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const id = str(fd, "groupId", 40);
  const name = str(fd, "name", 80);
  const description = str(fd, "description", 300) || null;
  const active = fd.get("active") === "on";
  if (name.length < 2) return { error: "Escriba el nombre del grupo." };
  if (await db.techGroup.findFirst({ where: { id: { not: id }, name: { equals: name, mode: "insensitive" } } })) return { error: "Ya existe otro grupo con ese nombre." };
  const { count } = await db.techGroup.updateMany({ where: { id }, data: { name, description, active } });
  if (!count) return { error: "Grupo no encontrado." };
  await audit({ action: "group.updated", actorId: admin.userId, targetId: id, detail: { name, active } });
  return done("Grupo guardado.");
}

export async function addGroupMemberAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const groupId = str(fd, "groupId", 40);
  const userId = str(fd, "userId", 40);
  const [group, user] = await Promise.all([
    db.techGroup.findUnique({ where: { id: groupId }, select: { id: true } }),
    db.user.findFirst({ where: { id: userId, active: true, role: { in: ["TECNICO", "ADMINISTRADOR"] } }, select: { name: true } }),
  ]);
  if (!group) return { error: "Grupo no encontrado." };
  if (!user) return { error: "Solo se pueden agregar técnicos o administradores activos." };
  await db.techGroupMember.upsert({ where: { groupId_userId: { groupId, userId } }, create: { groupId, userId }, update: {} });
  await audit({ action: "group.member_added", actorId: admin.userId, targetId: groupId, detail: { userId } });
  return done(`${user.name} agregado al grupo.`);
}

export async function removeGroupMemberAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const groupId = str(fd, "groupId", 40);
  const userId = str(fd, "userId", 40);
  const { count } = await db.techGroupMember.deleteMany({ where: { groupId, userId } });
  if (!count) return { error: "No pertenece al grupo." };
  await audit({ action: "group.member_removed", actorId: admin.userId, targetId: groupId, detail: { userId } });
  return done("Técnico quitado del grupo.");
}
