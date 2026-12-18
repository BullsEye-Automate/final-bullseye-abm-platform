// Envío del Reporte SDR 360 (lunes a viernes hábiles, 8:30 de Chile). Solo
// para jefatura y líderes de célula: destinatarios editables en Análisis →
// SDR → "Reporte SDR 360" (lib/mailRecipients.ts, clave "reporte_sdr_360";
// por defecto Adolfo, Ingri, Vanessa y Nicolle). Remitente:
// REPORTE_SDR_FROM → CELULAS_ALERTS_FROM (alertas@notificaciones…).
import { mailProvider, sendMail } from "@/lib/mailer";
import { getRecipients } from "@/lib/mailRecipients";
import { supabaseAdmin } from "@/lib/supabase";
import { fmt } from "./compute";
import { buildReport360Data, type Report360Data } from "./data";
import { renderReport360Png } from "./image";
import { renderReport360Pdf } from "./pdf";
import { dayLabel, monthName } from "./format";

const FROM_NAME = "BullsEye · Reporte SDR 360";

export function report360Recipients(): Promise<string[]> {
  return getRecipients("reporte_sdr_360");
}

function reportFrom(): string {
  return (
    process.env.REPORTE_SDR_FROM ||
    process.env.CELULAS_ALERTS_FROM ||
    (mailProvider() === "resend" ? "onboarding@resend.dev" : "ihincapie@bullseye-abm.com")
  );
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)}%` : "—");

function emailHtml(r: Report360Data, filename: string, notice?: string): string {
  const T = r.totals;
  const urgent = r.alerts.filter((a) => a.level === "bad").slice(0, 3);
  const ritmo = r.daysLeft > 0
    ? `Faltan <b>${fmt(T.toSchedule)} agendamientos</b> en ${r.daysLeft} ${r.daysLeft === 1 ? "día hábil" : "días hábiles"}. Ayer: ${fmt(T.yesterday)} llamadas de ~${fmt(T.need)} necesarias.`
    : `Ya pasó el último día para agendar del mes. Ayer: ${fmt(T.yesterday)} llamadas.`;
  const warn = r.warnings.length
    ? `<p style="color:#8a6d00;font-size:12px">Avisos de datos: ${r.warnings.slice(0, 3).map((w) => esc(`${w.source}: ${w.message}`)).join(" · ")}</p>`
    : "";
  return `<div style="font-family:Arial,sans-serif;color:#1c1640;font-size:14px;line-height:1.5">
${notice ? `<p style="background:#fff4d6;border:1px solid #f5b300;border-radius:8px;padding:8px 12px;color:#6b4e00"><b>${esc(notice)}</b></p>` : ""}
<p><b>Reporte SDR 360 · ${esc(dayLabel(r.day))} · corte 8:30 hrs</b></p>
<p>Meta de ${esc(monthName(r.month))}: <b>${fmt(T.held)} de ${fmt(T.goal)} realizadas</b> (${pct(T.held, T.goal)}) · proyección ~${fmt(T.projected)} (${pct(T.projected, T.goal)}).<br>${ritmo}</p>
${urgent.length ? `<p><b>Urgente:</b></p><ul>${urgent.map((a) => `<li>${esc(a.text)} <span style="color:#0f9488">» ${esc(a.action)}</span> <b>(${esc(a.owner)})</b></li>`).join("")}</ul>` : ""}
<p>El detalle (alertas, clientes, stock y SDR por célula) va en el PDF adjunto (<i>${esc(filename)}</i>). Para reenviarlo por WhatsApp, compártelo como documento: así no pierde calidad.</p>
${warn}
<p style="color:#8a84ab;font-size:12px">Correo automático del portal BullsEye, solo para jefatura y líderes de célula · Fuentes: Allo, planilla de metas y reuniones, Centro de prospección. No reemplaza el Reporte SDR de las 13:00 y 18:30.</p>
</div>`;
}

export async function buildReport360Png(day?: string): Promise<{ report: Report360Data; png: Buffer; filename: string }> {
  const report = await buildReport360Data(day);
  const png = await renderReport360Png(report);
  return { report, png, filename: `reporte_sdr_360_${report.day}.png` };
}

export async function buildReport360Pdf(day?: string): Promise<{ report: Report360Data; pdf: Buffer; filename: string }> {
  const report = await buildReport360Data(day);
  const pdf = await renderReport360Pdf(report);
  return { report, pdf, filename: `Reporte SDR 360 ${report.day}.pdf` };
}

export async function sendReport360(opts: { to?: string[]; notice?: string } = {}) {
  const { report, pdf, filename } = await buildReport360Pdf();
  const to = opts.to?.length ? opts.to : await report360Recipients();
  const subject = `Reporte SDR 360 · ${dayLabel(report.day)} · corte 8:30`;
  const { id } = await sendMail({
    from: reportFrom(),
    fromName: FROM_NAME,
    to,
    subject,
    html: emailHtml(report, filename, opts.notice),
    attachments: [{ filename, content: pdf, contentType: "application/pdf" }],
  });
  return { id, to, subject, filename, day: report.day, totals: report.totals, alerts: report.alerts.length, bytes: pdf.length };
}

// ─── Registro de envíos (allo_response_cache, 3 días) ───────────────────────
const sentKey = (day: string) => `reporte_sdr_360_sent:${day}`;
const failKey = (day: string) => `reporte_sdr_360_fail:${day}`;

async function put(key: string, response: unknown) {
  const { error } = await supabaseAdmin()
    .from("allo_response_cache")
    .upsert({ cache_key: key, response, expires_at: new Date(Date.now() + 3 * 86_400_000).toISOString() }, { onConflict: "cache_key" });
  if (error) console.error(`No se pudo guardar ${key}:`, error.message);
}
async function get(key: string): Promise<any | null> {
  try {
    const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", key).maybeSingle();
    return data?.response ?? null;
  } catch {
    return null;
  }
}

export const markReport360Sent = (day: string) => put(sentKey(day), { sentAt: new Date().toISOString() });
export const wasReport360Sent = async (day: string) => !!(await get(sentKey(day)));
export const markReport360Failure = (day: string, reason: string) => put(failKey(day), { reason, at: new Date().toISOString() });
export const lastReport360Failure = async (day: string): Promise<string | null> => (await get(failKey(day)))?.reason ?? null;

export async function sendReport360FailureNotice(reason: string): Promise<void> {
  await sendMail({
    from: reportFrom(),
    fromName: FROM_NAME,
    to: await report360Recipients(),
    subject: "No se pudo generar el Reporte SDR 360 de hoy",
    html: `<div style="font-family:Arial,sans-serif;color:#1c1640;font-size:14px;line-height:1.5">
<p>El Reporte SDR 360 de las 8:30 no se pudo generar, ni con los reintentos automáticos cada 15 minutos.</p>
<p style="color:#54516e">Motivo: ${esc(reason)}</p>
<p>Se puede enviar a mano desde Análisis → SDR → “Reporte SDR 360” → <b>Enviar ahora</b>.</p>
</div>`,
  });
}
