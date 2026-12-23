import type { SlaView } from "@/lib/sla/sla";
import { formatMinutes } from "@/lib/sla/calendar";
import type { TicketPriority, TicketStatus } from "@/generated/prisma/enums";
import { PRIORITY_LABEL, PRIORITY_STYLE, STATUS_LABEL, STATUS_STYLE } from "@/lib/tickets/labels";

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${PRIORITY_STYLE[priority]}`}>{PRIORITY_LABEL[priority]}</span>;
}

/** Estado del ANS: tiempo restante, vencido, en pausa o resultado final. */
export function SlaBadge({ sla }: { sla: SlaView }) {
  const base = "whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium";
  switch (sla.kind) {
    case "none":
      return <span className="text-xs text-slate-400">Sin ANS</span>;
    case "pending":
      return <span className={`${base} bg-sky-100 text-sky-800`}>Por definir</span>;
    case "paused":
      return <span className={`${base} bg-purple-100 text-purple-800`}>En pausa</span>;
    case "done":
      return sla.met ? (
        <span className={`${base} bg-green-100 text-green-800`}>Cumplido</span>
      ) : (
        <span className={`${base} bg-red-100 text-red-800`}>Incumplido</span>
      );
    case "running":
      if (sla.overdue) return <span className={`${base} bg-red-600 text-white`}>Vencido hace {formatMinutes(sla.remaining)}</span>;
      return (
        <span className={`${base} ${sla.remaining <= 120 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>
          Vence en {formatMinutes(sla.remaining)}
        </span>
      );
  }
}
