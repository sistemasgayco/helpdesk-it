-- CreateEnum
CREATE TYPE "ApprovalStage" AS ENUM ('DIRECTOR', 'GERENCIA');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('NO_APLICA', 'PENDIENTE', 'ENVIADO', 'FALLIDO');

-- AlterEnum
ALTER TYPE "PurchaseStatus" ADD VALUE 'PENDIENTE_DIRECTOR';

-- AlterTable
ALTER TABLE "PurchaseApproval" ADD COLUMN     "stage" "ApprovalStage" NOT NULL DEFAULT 'GERENCIA';

-- AlterTable
ALTER TABLE "PurchaseRequest" ADD COLUMN     "directorId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "directorId" TEXT,
ADD COLUMN     "emailNotifications" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailStatus" "EmailStatus" NOT NULL DEFAULT 'NO_APLICA',
    "emailTries" INTEGER NOT NULL DEFAULT 0,
    "emailError" TEXT,
    "emailedAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_emailStatus_createdAt_idx" ON "Notification"("emailStatus", "createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_directorId_fkey" FOREIGN KEY ("directorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_directorId_fkey" FOREIGN KEY ("directorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

