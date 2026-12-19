# Helpdesk IT

Plataforma de mesa de ayuda IT multiempresa: gestión de tickets, inventario tecnológico y aprobación de compras, con roles de **usuario**, **técnico** y **administrador** por empresa.

## Stack

- Next.js (App Router, TypeScript, Tailwind CSS)
- PostgreSQL + Prisma ORM
- Autenticación con Auth.js (pendiente)

## Módulos

| Módulo | Estado |
| --- | --- |
| Empresas y usuarios con rol por empresa | Modelo de datos listo |
| Tickets (estados, prioridades, categorías, comentarios internos) | Modelo de datos listo |
| Inventario tecnológico (activos asignados a usuarios) | Modelo de datos listo |
| Solicitudes y aprobación de compras | Modelo de datos listo |
| Autenticación y permisos por rol | Pendiente |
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
