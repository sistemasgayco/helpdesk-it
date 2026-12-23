-- ANS automático o manual por categoría. En las subcategorías, NULL = hereda.
CREATE TYPE "SlaMode" AS ENUM ('AUTOMATICO', 'MANUAL');

ALTER TYPE "TicketEventType" ADD VALUE 'ANS';

ALTER TABLE "TicketCategory" ADD COLUMN "slaMode" "SlaMode";

ALTER TABLE "Ticket" ADD COLUMN "slaManual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "slaStartAt" TIMESTAMP(3);
