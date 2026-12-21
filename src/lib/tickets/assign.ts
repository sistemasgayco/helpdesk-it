import "server-only";
// Asignación automática: cada categoría (o su categoría padre) puede tener un
// grupo de técnicos. El ticket se asigna al miembro activo con menos tickets
// abiertos; si hay empate, al que lleva más tiempo sin recibir uno.
import { db } from "@/lib/db";
import { OPEN_STATUSES } from "./labels";
import { notify } from "@/lib/notify/notify";

/** Grupo que atiende una categoría: el suyo o, si no tiene, el de su categoría padre. */
export async function groupForCategory(categoryId: string | null) {
  if (!categoryId) return null;
  const c = await db.ticketCategory.findUnique({
    where: { id: categoryId },
    select: {
      group: { select: { id: true, name: true, active: true } },
      parent: { select: { group: { select: { id: true, name: true, active: true } } } },
    },
  });
  const g = c?.group ?? c?.parent?.group ?? null;
  return g?.active ? g : null;
}

/** Técnico del grupo con menos carga, o null si el grupo no tiene miembros activos. */
export async function pickLeastLoaded(groupId: string) {
  const members = await db.techGroupMember.findMany({
    where: { groupId, user: { active: true, role: { in: ["TECNICO", "ADMINISTRADOR"] } } },
    select: { user: { select: { id: true, name: true } } },
  });
  if (members.length === 0) return null;
  const ids = members.map((m) => m.user.id);
  const [loads, last] = await Promise.all([
    db.ticket.groupBy({ by: ["assigneeId"], where: { assigneeId: { in: ids }, status: { in: OPEN_STATUSES } }, _count: { _all: true } }),
    db.ticket.groupBy({ by: ["assigneeId"], where: { assigneeId: { in: ids } }, _max: { createdAt: true } }),
  ]);
  const load = new Map(loads.map((l) => [l.assigneeId, l._count._all]));
  const lastAt = new Map(last.map((l) => [l.assigneeId, l._max.createdAt?.getTime() ?? 0]));
  const sorted = members
    .map((m) => m.user)
    .sort((a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) || (lastAt.get(a.id) ?? 0) - (lastAt.get(b.id) ?? 0) || a.name.localeCompare(b.name));
  return sorted[0];
}

/**
 * Envía el ticket al grupo de su categoría y lo asigna al técnico con menos carga.
 * Con keepAssignee=true no cambia un responsable que ya tenga el ticket.
 * Devuelve el nombre del técnico asignado, si hubo asignación.
 */
export async function autoRouteTicket(ticketId: string, actorId: string, opts: { keepAssignee?: boolean } = {}) {
  const t = await db.ticket.findUnique({
    where: { id: ticketId },
    select: { id: true, number: true, title: true, categoryId: true, groupId: true, assigneeId: true, status: true, assignee: { select: { name: true } }, company: { select: { name: true } } },
  });
  if (!t || t.status === "CERRADO" || t.status === "RESUELTO") return null;
  const group = await groupForCategory(t.categoryId);
  if (!group) {
    if (t.groupId) {
      await db.$transaction([
        db.ticket.update({ where: { id: t.id }, data: { groupId: null } }),
        db.ticketEvent.create({ data: { ticketId: t.id, actorId, type: "GRUPO", fromValue: null, toValue: null } }),
      ]);
    }
    return null;
  }

  const ops = [];
  if (group.id !== t.groupId) {
    ops.push(db.ticket.update({ where: { id: t.id }, data: { groupId: group.id } }));
    ops.push(db.ticketEvent.create({ data: { ticketId: t.id, actorId, type: "GRUPO", toValue: group.name } }));
  }
  let assigned: string | null = null;
  let assignedId: string | null = null;
  // Si el responsable actual pertenece al nuevo grupo, se respeta.
  const currentInGroup = t.assigneeId
    ? !!(await db.techGroupMember.findUnique({ where: { groupId_userId: { groupId: group.id, userId: t.assigneeId } } }))
    : false;
  if (!(opts.keepAssignee && t.assigneeId) && !currentInGroup) {
    const tech = await pickLeastLoaded(group.id);
    if (tech && tech.id !== t.assigneeId) {
      ops.push(db.ticket.update({ where: { id: t.id }, data: { assigneeId: tech.id } }));
      // fromValue "AUTO" marca la asignación automática en el historial.
      ops.push(db.ticketEvent.create({ data: { ticketId: t.id, actorId, type: "ASIGNACION", fromValue: "AUTO", toValue: tech.name } }));
      assigned = tech.name;
      assignedId = tech.id;
    }
  }
  if (ops.length) await db.$transaction(ops);
  if (assignedId) {
    await notify([assignedId], { title: `Se le asignó el ticket #${t.number} (${group.name})`, body: `«${t.title}» · ${t.company.name}\nAsignación automática por menor carga.`, link: `/tickets/${t.id}` });
  }
  return assigned;
}
