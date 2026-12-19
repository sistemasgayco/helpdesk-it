-- Iniciar sesión con número de documento (la tabla User estaba vacía al aplicar esto).
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "documentNumber" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "User_documentNumber_key" ON "User"("documentNumber");

