import "server-only";
// Envío de correo de avisos. Dos formas (los datos van en .env, nunca en el código):
//  1. SMTP (p. ej. Microsoft 365: smtp.office365.com:587 con STARTTLS):
//       SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM (opcional)
//  2. Microsoft Graph (permiso de aplicación Mail.Send):
//       M365_TENANT_ID, M365_CLIENT_ID, M365_CLIENT_SECRET, M365_SENDER
// Si están las dos, se usa SMTP. APP_URL: dirección de la app para los enlaces.
import nodemailer, { type Transporter } from "nodemailer";

type Token = { value: string; expiresAt: number };
let token: Token | null = null;

function smtpConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

function graphConfigured() {
  return !!(process.env.M365_TENANT_ID && process.env.M365_CLIENT_ID && process.env.M365_CLIENT_SECRET && process.env.M365_SENDER);
}

export function mailConfigured() {
  return smtpConfigured() || graphConfigured();
}

let smtp: Transporter | null = null;

function smtpTransport() {
  if (!smtp) {
    const port = Number(process.env.SMTP_PORT || 587);
    smtp = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465, // 587 usa STARTTLS
      // STARTTLS obligatorio salvo que se desactive a propósito (solo para pruebas).
      requireTLS: port !== 465 && process.env.SMTP_STARTTLS !== "false",
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
      tls: { minVersion: "TLSv1.2" },
      pool: true,
      maxConnections: 2,
      // Microsoft 365 limita a 30 mensajes por minuto por buzón.
      rateDelta: 60_000,
      rateLimit: 25,
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 30_000,
    });
  }
  return smtp;
}

async function sendSmtp(to: string, subject: string, html: string) {
  const from = process.env.MAIL_FROM || process.env.SMTP_USER!;
  try {
    await smtpTransport().sendMail({ from: { name: "Helpdesk IT", address: from }, to, subject, html });
  } catch (e) {
    const err = e as { responseCode?: number; response?: string; message?: string };
    // Explicación de los rechazos más comunes de Microsoft 365.
    const hint = /5\.7\.139|SmtpClientAuthentication is disabled/i.test(err.response ?? "")
      ? " (SMTP AUTH está desactivado para el buzón o el inquilino)"
      : /5\.7\.3|535/.test(err.response ?? "") ? " (usuario o contraseña SMTP incorrectos, o la cuenta exige MFA)"
      : /5\.7\.60|SendAsDenied/i.test(err.response ?? "") ? " (MAIL_FROM no coincide con la cuenta SMTP ni tiene permiso «Enviar como»)"
      : "";
    throw new Error(`SMTP: ${err.response ?? err.message ?? String(e)}${hint}`.slice(0, 480));
  }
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
  if (smtpConfigured()) return sendSmtp(to, subject, html);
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
export function emailHtml(title: string, body: string | null, link: string | null, footer = "Recibe este correo porque tiene activados los avisos por correo. Puede desactivarlos en «Mi cuenta».") {
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(appUrl(link))}" style="background:#1d4ed8;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">${link === "/login" ? "Entrar a Helpdesk IT" : "Abrir en Helpdesk IT"}</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:8px;border:1px solid #e2e8f0" cellpadding="0" cellspacing="0"><tr><td style="padding:24px">
<p style="margin:0 0 8px;color:#1d4ed8;font-weight:700">Helpdesk IT</p>
<h1 style="margin:0 0 12px;font-size:18px">${esc(title)}</h1>
${body ? `<p style="margin:0;white-space:pre-line;line-height:1.5">${esc(body)}</p>` : ""}
${button}
<p style="margin:24px 0 0;font-size:12px;color:#64748b">${esc(footer)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

/** Método de envío activo, para mostrarlo en administración (sin secretos). */
export function mailMethod(): string | null {
  if (smtpConfigured()) return `SMTP ${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587} como ${process.env.MAIL_FROM || process.env.SMTP_USER}`;
  if (graphConfigured()) return `Microsoft Graph como ${process.env.M365_SENDER}`;
  return null;
}
