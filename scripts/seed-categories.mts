// Carga las categorías de TI propuestas (no duplica las que ya existan).
// Uso: npm run seed:categorias
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

// [categoría, ANS en horas hábiles, [subcategoría, ANS propio opcional]]
const CATALOG: [string, number, [string, number?][]][] = [
  ["Solicitud de nuevo elemento", 40, [["Equipo de cómputo"], ["Periféricos (mouse, teclado, diadema)", 16], ["Licencia de software", 24], ["Línea o equipo celular"], ["Otro elemento"]]],
  ["Problema de hardware", 8, [["Computador no enciende o se reinicia"], ["Pantalla o monitor"], ["Impresora o escáner"], ["Periféricos"], ["Lentitud del equipo", 16]]],
  ["Problema de software", 8, [["Sistema operativo"], ["Ofimática (Office, PDF)"], ["Aplicación de la empresa / ERP", 4], ["Antivirus o virus", 4], ["Instalación de programa", 16]]],
  ["Creación de usuario", 8, [["Usuario de red y correo"], ["Usuario en aplicación de la empresa"], ["Desactivación de usuario (retiro)", 4]]],
  ["Permisos de carpeta compartida", 8, [["Acceso nuevo a carpeta"], ["Modificar o quitar permisos"], ["Nueva carpeta compartida", 16]]],
  ["Solicitud de desarrollo app", 160, [["Nueva aplicación"], ["Nueva funcionalidad", 80], ["Reporte o consulta nueva", 40]]],
  ["Modificación de software", 40, [["Cambio o ajuste solicitado"], ["Corrección de error", 16]]],
  ["Falla servicio de internet", 4, [["Sin internet en la sede", 2], ["Internet lento"], ["Wi-Fi"], ["VPN o acceso remoto"]]],
  ["Correo electrónico", 8, [["No envía o no recibe", 4], ["Configuración en equipo o celular"], ["Buzón lleno"]]],
  ["Contraseñas y accesos", 4, [["Restablecer contraseña", 2], ["Cuenta bloqueada", 2]]],
  ["Telefonía", 8, [["Teléfono IP o extensión"], ["Celular corporativo"]]],
  ["Otros", 16, [["Consulta general"]]],
];

let created = 0;
for (const [name, slaHours, subs] of CATALOG) {
  let parent = await db.ticketCategory.findFirst({ where: { parentId: null, name } });
  if (!parent) { parent = await db.ticketCategory.create({ data: { name, slaHours } }); created++; }
  for (const [sub, subHours] of subs) {
    const exists = await db.ticketCategory.findFirst({ where: { parentId: parent.id, name: sub } });
    if (!exists) { await db.ticketCategory.create({ data: { name: sub, parentId: parent.id, slaHours: subHours ?? null } }); created++; }
  }
}
console.log(`✓ ${created} categorías/subcategorías creadas.`);
await db.$disconnect();
