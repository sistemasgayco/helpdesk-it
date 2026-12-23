# Helpdesk IT

Plataforma de mesa de ayuda IT multiempresa: gestión de tickets, inventario tecnológico y aprobación de compras, con roles de **usuario**, **técnico** y **administrador** por empresa.

## Stack

- Next.js (App Router, TypeScript, Tailwind CSS)
- PostgreSQL + Prisma ORM
- Autenticación propia: Argon2id, sesiones en base de datos y MFA TOTP obligatorio

## Módulos

| Módulo | Estado |
| --- | --- |
| Inicio de sesión con MFA, empresas y permisos por rol | Listo |
| Administración de empresas, usuarios y auditoría | Listo |
| Tickets: estados, prioridades, categorías con ANS automático o manual en horas hábiles, observadores, historial | Listo |
| Grupos de técnicos con asignación automática por menor carga | Listo |
| Inventario tecnológico y elementos de cada usuario | Listo |
| Compras y repuestos: director de área (si aplica) → Gerencia → compra → recepción | Listo |
| Avisos en la app (campana) y por correo de Microsoft 365 | Listo (correo al configurar `M365_*` en `.env`) |
| Informes de KPI y ANS con gráficas y descarga CSV | Listo |
| Sincronización con OCS Inventory (cada hora y manual), áreas y reglas de clasificación | Listo (al configurar `OCS_DB_*`) |
| HTTPS | Pendiente |

### Correo de avisos (Microsoft 365)

**SMTP (opción usada):** en el Centro de administración de Microsoft 365, en el buzón remitente,
*Correo → Administrar aplicaciones de correo electrónico → SMTP autenticado* activado (y que no esté
bloqueado para todo el inquilino). Ponga `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`,
`SMTP_USER`, `SMTP_PASSWORD` y `APP_URL` en `.env` y reinicie el servicio. Pruebe con
*Administración → Enviarme un correo de prueba*. Si la cuenta tiene MFA, use una contraseña de aplicación
o un buzón de servicio sin MFA restringido a SMTP.

**Graph (alternativa):** aplicación en Entra ID con permiso de aplicación `Mail.Send` y `M365_*` en `.env`.

Los correos salen de una cola en la tabla `Notification`: si el envío falla se reintenta hasta 5 veces
(la columna `emailError` guarda el motivo). Cada persona puede apagarlos en «Mi cuenta».

### OCS Inventory

En el servidor OCS (MariaDB), un usuario de solo lectura desde la IP del helpdesk:

```sql
CREATE USER 'helpdesk_ro'@'192.168.70.9' IDENTIFIED BY '...';
GRANT SELECT ON ocsweb.* TO 'helpdesk_ro'@'192.168.70.9';
```

Configure `OCS_DB_*` en `.env` y reinicie. La sincronización (cada hora y con el botón de
*Inventario → OCS Inventory*): empareja por hostname (único) y serial; actualiza solo datos
técnicos (nunca estado, persona ni empresa; un elemento dado de baja sigue inactivo); los equipos
nuevos van a la empresa/área de la primera regla que coincida (TAG, descripción, hostname o dominio)
o quedan «Por clasificar». Nada se borra. Las sugerencias de persona salen del usuario de Windows
(campo «Usuario de Windows» del usuario) o de su nombre en la descripción del equipo.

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
- Bloqueo tras 5 fallos de contraseña o de código por cuenta
  (y por IP cuando hay un proxy de confianza, `TRUST_PROXY=true`). La espera es de 15 minutos,
  contados desde el último fallo; el administrador la cambia en `/admin/seguridad`
  y puede desbloquear a una persona de inmediato en `/admin/usuarios`.
- Eliminar un usuario (`/admin/usuarios`) lo borra por completo si no tiene historial; si lo
  tiene, borra su acceso y sus datos y conserva los registros con su nombre (`User.deletedAt`).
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
