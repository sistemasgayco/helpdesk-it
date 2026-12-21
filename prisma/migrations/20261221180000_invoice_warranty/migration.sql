-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "invoiceNumber" TEXT,
ADD COLUMN     "warrantyAlertFor" TIMESTAMP(3),
ADD COLUMN     "warrantyStart" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "assetId" TEXT;

-- CreateIndex
CREATE INDEX "Attachment_assetId_idx" ON "Attachment"("assetId");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

