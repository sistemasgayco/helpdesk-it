-- CreateEnum
CREATE TYPE "OcsRuleField" AS ENUM ('TAG', 'DESCRIPCION', 'HOSTNAME', 'DOMINIO');

-- CreateEnum
CREATE TYPE "OcsRuleOp" AS ENUM ('IGUAL', 'CONTIENE', 'EMPIEZA');

-- AlterEnum
ALTER TYPE "AssetEventType" ADD VALUE 'OCS';

-- DropForeignKey
ALTER TABLE "AssetEvent" DROP CONSTRAINT "AssetEvent_actorId_fkey";

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "areaId" TEXT,
ADD COLUMN     "hostname" TEXT;

-- AlterTable
ALTER TABLE "AssetEvent" ALTER COLUMN "actorId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "areaId" TEXT,
ADD COLUMN     "windowsUser" TEXT;

-- CreateTable
CREATE TABLE "Area" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Area_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OcsComputer" (
    "id" TEXT NOT NULL,
    "ocsId" INTEGER NOT NULL,
    "hostname" TEXT NOT NULL,
    "serialNumber" TEXT,
    "manufacturer" TEXT,
    "model" TEXT,
    "chassis" TEXT,
    "os" TEXT,
    "cpu" TEXT,
    "ramMb" INTEGER,
    "diskGb" INTEGER,
    "ipAddress" TEXT,
    "macAddress" TEXT,
    "lastUser" TEXT,
    "description" TEXT,
    "tag" TEXT,
    "domain" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "firstSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ignored" BOOLEAN NOT NULL DEFAULT false,
    "assetId" TEXT,

    CONSTRAINT "OcsComputer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OcsRule" (
    "id" TEXT NOT NULL,
    "field" "OcsRuleField" NOT NULL,
    "op" "OcsRuleOp" NOT NULL DEFAULT 'CONTIENE',
    "value" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "areaId" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OcsRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OcsSyncRun" (
    "id" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "trigger" TEXT NOT NULL,
    "ok" BOOLEAN,
    "seen" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "pending" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "OcsSyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Area_companyId_name_key" ON "Area"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "OcsComputer_ocsId_key" ON "OcsComputer"("ocsId");

-- CreateIndex
CREATE UNIQUE INDEX "OcsComputer_hostname_key" ON "OcsComputer"("hostname");

-- CreateIndex
CREATE UNIQUE INDEX "OcsComputer_assetId_key" ON "OcsComputer"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_hostname_key" ON "Asset"("hostname");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "Area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "Area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetEvent" ADD CONSTRAINT "AssetEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Area" ADD CONSTRAINT "Area_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OcsComputer" ADD CONSTRAINT "OcsComputer_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OcsRule" ADD CONSTRAINT "OcsRule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OcsRule" ADD CONSTRAINT "OcsRule_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "Area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

