// Al arrancar el servidor: cada minuto se envían los correos de aviso pendientes
// (incluye reintentos y lo que quedó en cola si el servidor se reinició).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { processEmailQueue } = await import("@/lib/notify/notify");
  const tick = () => processEmailQueue().catch((e) => console.error("[avisos]", e));
  setTimeout(tick, 15_000);
  setInterval(tick, 60_000).unref();
}
