import { db } from "@/lib/db";

// Comprueba que la app responde y que la base de datos está accesible.
// No expone datos: solo el estado.
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true, db: "ok" });
  } catch (error) {
    console.error("Health check falló:", error);
    return Response.json({ ok: false, db: "error" }, { status: 503 });
  }
}
