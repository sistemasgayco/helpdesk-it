-- CreateEnum
CREATE TYPE "DocType" AS ENUM ('ACTA_ENTREGA', 'MANTENIMIENTO');

-- CreateEnum
CREATE TYPE "DocStatus" AS ENUM ('BORRADOR', 'PENDIENTE_FIRMA', 'FIRMADO', 'ANULADO');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "logoPng" BYTEA;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "signatureAt" TIMESTAMP(3),
ADD COLUMN     "signaturePng" BYTEA;

-- CreateTable
CREATE TABLE "AssetDocument" (
    "id" TEXT NOT NULL,
    "type" "DocType" NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "DocStatus" NOT NULL DEFAULT 'BORRADOR',
    "companyId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "personId" TEXT,
    "createdById" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "maintenanceKind" TEXT,
    "performedAt" TIMESTAMP(3),
    "contentHash" TEXT,
    "tiSignerId" TEXT,
    "tiSignedAt" TIMESTAMP(3),
    "tiSignature" BYTEA,
    "personSignedAt" TIMESTAMP(3),
    "personSignature" BYTEA,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssetDocument_assetId_type_idx" ON "AssetDocument"("assetId", "type");

-- CreateIndex
CREATE INDEX "AssetDocument_personId_status_idx" ON "AssetDocument"("personId", "status");

-- CreateIndex
CREATE INDEX "AssetDocument_type_maintenanceKind_performedAt_idx" ON "AssetDocument"("type", "maintenanceKind", "performedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AssetDocument_type_number_key" ON "AssetDocument"("type", "number");

-- AddForeignKey
ALTER TABLE "AssetDocument" ADD CONSTRAINT "AssetDocument_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDocument" ADD CONSTRAINT "AssetDocument_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDocument" ADD CONSTRAINT "AssetDocument_personId_fkey" FOREIGN KEY ("personId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDocument" ADD CONSTRAINT "AssetDocument_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDocument" ADD CONSTRAINT "AssetDocument_tiSignerId_fkey" FOREIGN KEY ("tiSignerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

