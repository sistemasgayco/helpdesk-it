// Crea (o promueve) el administrador de la plataforma desde la consola del servidor.
// Uso: npm run admin:create
import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { hashPassword, passwordPolicyError } from "../src/lib/auth/password.ts";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

// Salida que se puede silenciar para no mostrar la contraseña al escribirla.
let muted = false;
const output = new Writable({
  write(chunk, _enc, cb) {
    if (!muted) process.stdout.write(chunk);
    cb();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: true });

async function ask(q: string) {
  return (await rl.question(q)).trim();
}

async function askSecret(q: string) {
  process.stdout.write(q);
  muted = true;
  const v = await rl.question("");
  muted = false;
  process.stdout.write("\n");
  return v;
}

try {
  console.log("== Crear administrador de la plataforma Helpdesk IT ==\n");
  const email = (await ask("Correo: ")).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Correo no válido");

  const existing = await db.user.findUnique({ where: { email } });
  const name = existing ? existing.name : await ask("Nombre completo: ");

  let password = "";
  for (;;) {
    password = await askSecret("Contraseña (mín. 12 caracteres): ");
    const err = passwordPolicyError(password, email);
    if (err) { console.log(`  ✗ ${err}`); continue; }
    if ((await askSecret("Repita la contraseña: ")) !== password) { console.log("  ✗ No coinciden"); continue; }
    break;
  }

  const companyName = await ask("Nombre de la primera empresa (Enter para omitir): ");
  const passwordHash = await hashPassword(password);

  const user = existing
    ? await db.user.update({ where: { id: existing.id }, data: { isPlatformAdmin: true, active: true, passwordHash, mustChangePassword: false, passwordChangedAt: new Date() } })
    : await db.user.create({ data: { email, name, passwordHash, isPlatformAdmin: true, passwordChangedAt: new Date() } });

  if (companyName) {
    const company = await db.company.create({ data: { name: companyName } });
    await db.membership.create({ data: { userId: user.id, companyId: company.id, role: "ADMINISTRADOR" } });
    console.log(`✓ Empresa «${companyName}» creada con ${email} como administrador.`);
  }
  await db.session.deleteMany({ where: { userId: user.id } });
  await db.auditLog.create({ data: { action: existing ? "admin.promoted_cli" : "admin.created_cli", actorId: user.id, targetId: user.id } });

  console.log(`✓ ${email} es administrador de la plataforma.`);
  console.log("  Al entrar por primera vez deberá configurar la verificación en dos pasos.");
} catch (e) {
  console.error("✗ Error:", e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  rl.close();
  await db.$disconnect();
}
