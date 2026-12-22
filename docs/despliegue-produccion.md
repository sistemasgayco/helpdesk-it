# Migración de Helpdesk IT al servidor de producción

Guía para pasar la aplicación del servidor de pruebas (srvhelpdesk) al servidor de
producción **sin perder datos**. No contiene contraseñas: todas viven en el `.env`
de cada servidor, que nunca se sube al repositorio.

## 1. Qué hay que llevar

| Qué | Dónde está hoy | Cómo se lleva |
|---|---|---|
| Código | GitHub (repositorio privado `helpdesk-it`) | `git clone` |
| Base de datos (usuarios, tickets, inventario, actas, **firmas y logos**) | PostgreSQL en Docker, puerto 5433 | `pg_dump -Fc` → `pg_restore` |
| Archivos subidos (cotizaciones, facturas) | `storage/uploads/` | copiar la carpeta (`rsync`/`scp`) |
| Configuración y secretos | `.env` | copiar el archivo **por un canal seguro** (no por correo ni chat) |

> `ENCRYPTION_KEY` y `AUTH_SECRET` deben ser **los mismos** en producción: con ellos
> están cifrados los secretos de la verificación en dos pasos. Si cambian, nadie
> podrá entrar con su código y habría que restablecer la verificación a todos.

## 2. Preparar el servidor de producción

1. Ubuntu LTS actualizado, usuario de servicio (p. ej. `soporte`), zona horaria `America/Bogota`.
2. Docker y Docker Compose (para PostgreSQL 17).
3. Node.js 26 (la misma versión que srvhelpdesk: `node -v`).
4. Proxy con HTTPS delante de la app (Caddy o Nginx + certificado). La app escucha en `127.0.0.1:3000`.
5. Firewall: abrir solo 443 (y 80 para redirigir a HTTPS). PostgreSQL queda solo en `127.0.0.1`.
6. Nombre DNS interno o público (p. ej. `helpdesk.transportesgayco.com`) apuntando al servidor.

## 3. Pasos de la migración (ventana corta, sin usuarios conectados)

En **srvhelpdesk** (origen):

```bash
sudo systemctl stop helpdesk-it                      # que nadie escriba durante la copia
cd ~/helpdesk-it
docker exec helpdesk-it-db-1 pg_dump -U helpdesk -Fc helpdesk > ~/backups/helpdesk-migracion.dump
tar czf ~/backups/uploads-migracion.tgz storage/uploads
```

En **producción** (destino):

```bash
git clone git@github.com:sistemasgayco/helpdesk-it.git ~/helpdesk-it
cd ~/helpdesk-it
# copiar aquí el .env de srvhelpdesk y ajustar APP_URL, COOKIE_SECURE=true y OCS_DB_HOST si cambia
docker compose up -d db
docker exec -i helpdesk-it-db-1 pg_restore -U helpdesk -d helpdesk --no-owner < helpdesk-migracion.dump
tar xzf uploads-migracion.tgz                         # recrea storage/uploads
chmod -R go-rwx storage
npm ci
npx prisma migrate deploy                             # no debería aplicar nada nuevo
npm run build
sudo cp deploy/helpdesk-it.service /etc/systemd/system/   # revisar rutas y usuario
sudo systemctl daemon-reload && sudo systemctl enable --now helpdesk-it
curl -s http://127.0.0.1:3000/api/health
```

## 4. Ajustes que dependen del servidor nuevo

- **`.env`**: `APP_URL=https://<dominio>` (los enlaces de los correos), `COOKIE_SECURE=true` (solo con HTTPS).
- **OCS Inventory**: el usuario `helpdesk_ro` solo puede entrar desde la IP de srvhelpdesk.
  En el servidor OCS (MariaDB) dar el mismo permiso de **solo lectura** a la IP nueva:
  `GRANT SELECT ON ocsweb.* TO 'helpdesk_ro'@'<IP-nueva>' IDENTIFIED BY '<misma clave>';`
- **Correo (Microsoft 365)**: no cambia; probar con «Administración → Correo de prueba».
- **Copias de seguridad**: programar `pg_dump` diario y copia de `storage/uploads` a **otra máquina**
  (no en el mismo disco).

## 5. Verificación

1. Entrar con un administrador (contraseña + código).
2. Abrir un ticket, un equipo del inventario, un acta firmada (debe verse la firma) y una factura adjunta.
3. «Inventario → OCS → Sincronizar ahora» debe terminar sin error.
4. Correo de prueba desde Administración.
5. Revisar `journalctl -u helpdesk-it -n 100` sin errores.

Cuando todo esté bien: enviar los correos de bienvenida (Administración → Usuarios) y
apagar el servicio en srvhelpdesk para que nadie siga usando el servidor de pruebas.
