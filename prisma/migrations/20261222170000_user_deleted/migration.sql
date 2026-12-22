-- Usuarios eliminados que conservan historial (tickets, compras, actas...).
ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);
