import "server-only";
// Lectura de la base de OCS Inventory (MariaDB/MySQL) con un usuario de SOLO
// LECTURA. Datos de conexión en .env: OCS_DB_HOST, OCS_DB_PORT, OCS_DB_NAME,
// OCS_DB_USER, OCS_DB_PASSWORD y OCS_DB_TZ (zona horaria de la base, -05:00 por defecto).
import mysql from "mysql2/promise";

export function ocsConfigured() {
  return !!(process.env.OCS_DB_HOST && process.env.OCS_DB_USER && process.env.OCS_DB_PASSWORD);
}

export type OcsRow = {
  ocsId: number;
  hostname: string;
  serialNumber: string | null;
  manufacturer: string | null;
  model: string | null;
  chassis: string | null;
  os: string | null;
  cpu: string | null;
  ramMb: number | null;
  diskGb: number | null;
  ipAddress: string | null;
  macAddress: string | null;
  lastUser: string | null;
  description: string | null;
  tag: string | null;
  domain: string | null;
  lastSeenAt: Date | null;
};

const clean = (v: unknown, max = 200): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
  return s || null;
};

// Seriales que los fabricantes dejan por defecto: no sirven para identificar equipos.
const JUNK_SERIAL = /^(to be filled.*|default string|system serial number|none|n\/a|0+|1234567890|123456789|not specified|chassis serial number|\.+|-+|x+)$/i;
export function usableSerial(v: string | null) {
  return v && !JUNK_SERIAL.test(v.trim()) && v.trim().length >= 3 ? v.trim() : null;
}

/** Convierte "AAAA-MM-DD HH:MM:SS" (hora de la base de OCS) en fecha. */
function ocsDate(v: unknown): Date | null {
  const s = clean(v, 30);
  if (!s || s.startsWith("0000")) return null;
  const tz = /^[+-]\d{2}:\d{2}$/.test(process.env.OCS_DB_TZ ?? "") ? process.env.OCS_DB_TZ! : "-05:00";
  const d = new Date(`${s.replace(" ", "T")}${tz}`);
  return isNaN(d.getTime()) ? null : d;
}

export async function connectOcs() {
  return mysql.createConnection({
    host: process.env.OCS_DB_HOST,
    port: Number(process.env.OCS_DB_PORT || 3306),
    user: process.env.OCS_DB_USER,
    password: process.env.OCS_DB_PASSWORD,
    database: process.env.OCS_DB_NAME || "ocsweb",
    connectTimeout: 15_000,
    dateStrings: true,
    charset: "utf8mb4",
    supportBigNumbers: true,
  });
}

/** Lee todos los equipos de OCS (sin los grupos internos de OCS). */
export async function readOcsComputers(): Promise<OcsRow[]> {
  const conn = await connectOcs();
  try {
    // Garantía adicional: la sesión no puede escribir aunque el usuario tuviera permisos.
    await conn.query("SET SESSION TRANSACTION READ ONLY");
    const [hw] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT h.ID, h.NAME, h.WORKGROUP, h.USERDOMAIN, h.OSNAME, h.OSVERSION, h.PROCESSORT, h.MEMORY,
              h.IPADDR, h.LASTCOME, h.LASTDATE, h.USERID, h.DESCRIPTION,
              b.SMANUFACTURER, b.SMODEL, b.SSN, b.TYPE AS CHASSIS, a.TAG
         FROM hardware h
         LEFT JOIN bios b ON b.HARDWARE_ID = h.ID
         LEFT JOIN accountinfo a ON a.HARDWARE_ID = h.ID
        WHERE h.DEVICEID NOT IN ('_SYSTEMGROUP_', '_DOWNLOADGROUP_')`,
    );
    const [disks] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT HARDWARE_ID, SUM(DISKSIZE) AS MB FROM storages
        WHERE DISKSIZE > 0 AND (TYPE IS NULL OR (TYPE NOT LIKE '%USB%' AND TYPE NOT LIKE '%Removable%'))
        GROUP BY HARDWARE_ID`,
    );
    const [nets] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT HARDWARE_ID, MACADDR, IPADDRESS FROM networks WHERE MACADDR IS NOT NULL AND MACADDR <> ''`,
    );
    const disk = new Map(disks.map((d) => [Number(d.HARDWARE_ID), Number(d.MB)]));
    const mac = new Map<number, string>();
    for (const n of nets) {
      const id = Number(n.HARDWARE_ID);
      // Preferir la tarjeta que tiene la IP principal del equipo.
      const main = hw.find((h) => Number(h.ID) === id)?.IPADDR;
      if (!mac.has(id) || (main && n.IPADDRESS === main)) mac.set(id, String(n.MACADDR));
    }
    return hw
      .filter((h) => clean(h.NAME))
      .map((h) => {
        const id = Number(h.ID);
        const ram = Number(h.MEMORY);
        const dmb = disk.get(id);
        return {
          ocsId: id,
          hostname: clean(h.NAME, 100)!.toUpperCase(),
          serialNumber: clean(h.SSN, 100),
          manufacturer: clean(h.SMANUFACTURER, 100),
          model: clean(h.SMODEL, 120),
          chassis: clean(h.CHASSIS, 60),
          os: clean([h.OSNAME, h.OSVERSION].filter(Boolean).join(" "), 150),
          cpu: clean(h.PROCESSORT, 150),
          ramMb: Number.isFinite(ram) && ram > 0 ? Math.round(ram) : null,
          diskGb: dmb && Number.isFinite(dmb) ? Math.round(dmb / 1024) : null,
          ipAddress: clean(h.IPADDR, 60),
          macAddress: clean(mac.get(id), 40),
          lastUser: clean(h.USERID, 100),
          description: clean(h.DESCRIPTION, 300),
          tag: clean(h.TAG, 100),
          domain: clean(h.USERDOMAIN || h.WORKGROUP, 100),
          lastSeenAt: ocsDate(h.LASTCOME) ?? ocsDate(h.LASTDATE),
        };
      });
  } finally {
    await conn.end().catch(() => {});
  }
}
