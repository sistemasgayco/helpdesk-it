import "server-only";
// Envío de correo por Microsoft 365 con Microsoft Graph (permiso de aplicación
// Mail.Send). Los datos van en .env, nunca en el código:
//   M365_TENANT_ID, M365_CLIENT_ID, M365_CLIENT_SECRET, M365_SENDER
//   APP_URL (dirección con la que los usuarios abren la app, para los enlaces)

type Token = { value: string; expiresAt: number };
let token: Token | null = null;

export function mailConfigured() {
  return !!(process.env.M365_TENANT_ID && process.env.M365_CLIENT_ID && process.env.M365_CLIENT_SECRET && process.env.M365_SENDER);
}

async function accessToken(): Promise<string> {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(process.env.M365_TENANT_ID!)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.M365_CLIENT_ID!,
      client_secret: process.env.M365_CLIENT_SECRET!,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !data.access_token) throw new Error(`Microsoft 365 (token): ${data.error_description?.split("\r\n")[0] ?? res.status}`);
  token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return token.value;
}

export async function sendMail(to: string, subject: string, html: string) {
  const sender = process.env.M365_SENDER!;
  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: { subject, body: { contentType: "HTML", content: html }, toRecipients: [{ emailAddress: { address: to } }] },
      saveToSentItems: false,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401) token = null;
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    throw new Error(`Microsoft 365 (${res.status}): ${err.error?.code ?? ""} ${err.error?.message ?? ""}`.trim());
  }
}

export function appUrl(path = "") {
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return base + path;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Correo sencillo y legible en Outlook (tablas y estilos en línea). */
export function emailHtml(title: string, body: string | null, link: string | null) {
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(appUrl(link))}" style="background:#1d4ed8;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">Abrir en Helpdesk IT</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:8px;border:1px solid #e2e8f0" cellpadding="0" cellspacing="0"><tr><td style="padding:24px">
<p style="margin:0 0 8px;color:#1d4ed8;font-weight:700">Helpdesk IT</p>
<h1 style="margin:0 0 12px;font-size:18px">${esc(title)}</h1>
${body ? `<p style="margin:0;white-space:pre-line;line-height:1.5">${esc(body)}</p>` : ""}
${button}
<p style="margin:24px 0 0;font-size:12px;color:#64748b">Recibe este correo porque tiene activados los avisos por correo. Puede desactivarlos en «Mi cuenta».</p>
</td></tr></table></td></tr></table></body></html>`;
}
