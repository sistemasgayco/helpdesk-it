# Helpdesk IT

Plataforma de mesa de ayuda IT multiempresa: gestión de tickets, inventario tecnológico y aprobación de compras, con roles de **usuario**, **técnico** y **administrador** por empresa.

## Stack

- Next.js (App Router, TypeScript, Tailwind CSS)
- PostgreSQL + Prisma ORM
- Autenticación propia: Argon2id, sesiones en base de datos y MFA TOTP obligatorio

## Módulos

| Módulo | Estado |
| --- | --- |
| Empresas y usuarios con rol por empresa | Modelo de datos listo |
| Tickets: crear, seguir, asignar, estados, prioridades, categorías, notas internas, historial | Listo |
| Inventario tecnológico (activos asignados a usuarios) | Modelo de datos listo |
| Solicitudes y aprobación de compras | Modelo de datos listo |
| Inicio de sesión con MFA, empresas y permisos por rol | Listo |
| Administración de empresas, usuarios y auditoría | Listo |
| Interfaz de cada módulo | Pendiente |

## Puesta en marcha en el servidor (Ubuntu, sin sudo)

- Node.js LTS instalado para el usuario en `~/.local/lib/node` (añadido al `PATH` en `~/.bashrc`).
- PostgreSQL 17 en Docker (`docker compose`), escuchando solo en `127.0.0.1:5433`
  para no chocar con otro PostgreSQL que ya usa el 5432.

```bash
cp .env.example .env        # y ponga claves reales (POSTGRES_PASSWORD, DATABASE_URL, AUTH_SECRET)
docker compose up -d        # PostgreSQL
npm install
npm run db:migrate          # crea las tablas
npm run build && npm run start   # http://<ip-del-servidor>:3000
```

Comprobación: `curl localhost:3000/api/health` debe responder `{"ok":true,"db":"ok",...}`.

El modelo de datos está en `prisma/schema.prisma`.

## Primer administrador

```bash
npm run admin:create
```

Pide número de documento (será el usuario para entrar), nombre, correo de contacto, contraseña (oculta) y, opcionalmente, la primera empresa.
Ese usuario queda como **administrador**. En su primer acceso configura la
verificación en dos pasos. Desde ahí todo se gestiona en la web, en **Administración**.

## Roles

| Rol | Alcance |
| --- | --- |
| Administrador | Todas las empresas. Módulo de administración: empresas, usuarios, roles, auditoría. |
| Técnico | Todas las empresas (elige en cuál trabajar). |
| Usuario | Solo las empresas que le asigne un administrador. |

## Seguridad del inicio de sesión

- Contraseñas con **Argon2id** (64 MiB, 3 pasadas) y política de mínimo 12 caracteres.
- **MFA obligatorio** para todas las cuentas: TOTP (Google/Microsoft Authenticator, etc.)
  y 10 códigos de recuperación de un solo uso. El secreto TOTP se guarda cifrado
  (AES-256-GCM, `ENCRYPTION_KEY`) y un mismo código no se acepta dos veces.
- Sesiones en PostgreSQL: en la cookie va un token aleatorio de 256 bits y en la base
  solo su SHA-256. Cookie `HttpOnly` + `SameSite=Lax`; token nuevo tras el segundo factor.
  Caducan a las 12 h o tras 2 h de inactividad. Cambiar la contraseña cierra las demás sesiones.
- Bloqueo de 15 minutos tras 5 fallos de contraseña o de código por cuenta
  (y por IP cuando hay un proxy de confianza, `TRUST_PROXY=true`).
- Aislamiento por empresa: la empresa activa sale de la sesión y en cada petición se
  comprueba que el usuario pueda trabajar en ella (`src/lib/auth/dal.ts`). Cambiar el
  rol de alguien cierra sus sesiones.
- Auditoría de accesos y cambios administrativos (`/admin/auditoria`).
- Cabeceras CSP, `X-Frame-Options`, `nosniff`, etc. (`next.config.ts`).

**Pendiente importante:** servir la app por **HTTPS** y luego poner
`COOKIE_SECURE="true"`. Mientras sea HTTP, las contraseñas viajan sin cifrar por la red local.

## Desplegar cambios

```bash
npm run build && sudo systemctl restart helpdesk-it
```
