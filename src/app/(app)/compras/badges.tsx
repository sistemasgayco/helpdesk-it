import type { PurchaseStatus } from "@/generated/prisma/enums";
import { PURCHASE_STATUS_LABEL, PURCHASE_STATUS_STYLE } from "@/lib/purchases/labels";

export function PurchaseStatusBadge({ status }: { status: PurchaseStatus }) {
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${PURCHASE_STATUS_STYLE[status]}`}>{PURCHASE_STATUS_LABEL[status]}</span>;
}
