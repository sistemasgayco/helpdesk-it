-- Técnicos y administradores pasan a ser personal de TI con acceso a todas las empresas.
ALTER TABLE "User" ADD COLUMN "role" "Role" NOT NULL DEFAULT 'USUARIO';

-- Conservar el rol más alto que tenía cada persona.
UPDATE "User" SET "role" = 'ADMINISTRADOR' WHERE "isPlatformAdmin" = true;
UPDATE "User" u SET "role" = 'ADMINISTRADOR'
  WHERE u."role" = 'USUARIO' AND EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m."role" = 'ADMINISTRADOR');
UPDATE "User" u SET "role" = 'TECNICO'
  WHERE u."role" = 'USUARIO' AND EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m."role" = 'TECNICO');

-- El personal de TI no necesita membresías.
DELETE FROM "Membership" m USING "User" u WHERE m."userId" = u.id AND u."role" <> 'USUARIO';

ALTER TABLE "Membership" DROP COLUMN "role";
ALTER TABLE "User" DROP COLUMN "isPlatformAdmin";
