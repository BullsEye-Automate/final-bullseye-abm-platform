import { sendMail } from "@/lib/mailer";

// ACTI · correos simples (alertas al equipo, cambios de plan, revenue share).
// Mismo remitente que los avisos de eventos.

const FROM = process.env.ACTI_ALERTS_FROM ?? process.env.CELULAS_ALERTS_FROM ?? "alertas@notificaciones.bullseye-abm.com";
export const ACTI_APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://portal.bullseye-abm.com";

export const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// `html` = cuerpo ya armado (escapar los datos con escHtml)
export async function sendActiMail(to: (string | null | undefined)[], subject: string, html: string, link?: { href: string; label: string }) {
  const list = [...new Set(to.filter((x): x is string => !!x && x.includes("@")).map((x) => x.toLowerCase()))];
  if (!list.length) return false;
  const body = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#251762">${html}${
    link ? `<p><a href="${ACTI_APP_URL}${link.href}" style="color:#1FA39B">${escHtml(link.label)}</a></p>` : ""
  }<p style="color:#888;font-size:12px">ACTI · Red de Negocios — Operado por BullsEye</p></div>`;
  await sendMail({ from: FROM, fromName: "ACTI · Red de Negocios", to: list, subject, html: body });
  return true;
}
