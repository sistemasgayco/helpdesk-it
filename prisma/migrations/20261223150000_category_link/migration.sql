-- Enlace opcional por categoría (guía, formulario, aplicación...). La subcategoría sin enlace hereda.
ALTER TABLE "TicketCategory" ADD COLUMN "linkUrl" TEXT,
ADD COLUMN "linkLabel" TEXT;
