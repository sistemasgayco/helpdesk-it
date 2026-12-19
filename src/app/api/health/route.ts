import { db } from "@/lib/db";

// Comprueba que la app responde y que la base de datos está accesible.
export async function GET() {
  try {
    const companies = await db.company.count();
    return Response.json({ ok: true, db: "ok", companies });
  } catch (error) {
    console.error("Health check falló:", error);
    return Response.json({ ok: false, db: "error" }, { status: 503 });
  }
}
