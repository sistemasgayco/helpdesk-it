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

## Puesta en marcha local

```bash
cp .env.example .env
docker compose up -d        # PostgreSQL local
npm install
npm run db:migrate          # crea las tablas
npm run dev                 # http://localhost:3000
```

El modelo de datos está en `prisma/schema.prisma`.
