// Tareas periódicas al arrancar el servidor:
//  - cada minuto se envían los correos de aviso pendientes (incluye reintentos);
//  - cada hora se sincroniza el inventario con OCS Inventory (si está configurado).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { processEmailQueue } = await import("@/lib/notify/notify");
  const mail = () => processEmailQueue().catch((e) => console.error("[avisos]", e));
  setTimeout(mail, 15_000);
  setInterval(mail, 60_000).unref();

  const { ocsConfigured } = await import("@/lib/ocs/reader");
  if (ocsConfigured()) {
    const { syncOcs } = await import("@/lib/ocs/sync");
    const ocs = () => syncOcs("automática").catch((e) => console.error("[ocs]", e));
    setTimeout(ocs, 2 * 60_000);
    setInterval(ocs, 60 * 60_000).unref();
  }
}
