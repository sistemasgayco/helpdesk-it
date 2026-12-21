-- AlterEnum
ALTER TYPE "AssetEventType" ADD VALUE 'COMPONENTE';

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "parentId" TEXT;

-- CreateIndex
CREATE INDEX "Asset_parentId_idx" ON "Asset"("parentId");

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

