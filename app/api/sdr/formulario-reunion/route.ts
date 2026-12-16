import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { identifySdr } from "@/lib/academiaSdr/server/progress";
import { COUNTRIES, HOLIDAYS } from "@/lib/feriados/calendar";
import { meetingPrefill, type MeetingPrefill } from "@/lib/dashboardSdr/ficha";
import { canWorkCompany } from "@/lib/dashboardSdr/permissions";

export const dynamic = "force-dynamic";

// Formulario de registro de reuniones de los SDR (el mismo de GitHub Pages
// del repo Hubspot-y-SDR-Dashboard, docs/index.html, que escribe por Apps
// Script en la planilla de reuniones). Se toma la versión publicada para no
// tener dos copias desalineadas; si GitHub Pages no responde se usa la copia
// del repo (content/formulario-reunion/index.html). Ver CLAUDE.md →
// "Formulario de reuniones".
// Se cubren los feriados cargados en lib/feriados/calendar.ts (mismo calendario
// de la Alerta de feriados).
const LIVE_URL = "https://bullseye-automate.github.io/Hubspot-y-SDR-Dashboard/";
const LIVE_TIMEOUT_MS = 5000;

async function loadLive(): Promise<string | null> {
  try {
    const res = await fetch(LIVE_URL, {
      signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const html = await res.text();
    // Resguardo: que sea realmente el formulario (y no una página de error).
    return html.includes("SCRIPT_URL") && html.includes('id="form"') ? html : null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  let raw = await loadLive();
  const source = raw ? "live" : "local";
  if (!raw) {
    try {
      raw = await fs.readFile(path.join(process.cwd(), "content/formulario-reunion/index.html"), "utf8");
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message || "No se encontró el formulario" }, { status: 500 });
    }
  }
  // El logo es relativo a GitHub Pages: dentro del portal se usa el de la marca.
  const html = raw.replace(/(["'])\.\/logo-white\.png\1/g, '"/brand/bullseye-logo-white.png"');

  // SDR de la sesión (correo → Maestra) para dejarlo elegido en el formulario.
  const email = await currentUserEmail();
  const sdrName = email ? (await identifySdr(email).catch(() => ({ sdrName: null }))).sdrName : null;

  // Puente de la plataforma (SDR, feriados y resumen con IA): se inyecta al
  // final del HTML, después del script del formulario.
  let bridge = "";
  try {
    bridge = await fs.readFile(path.join(process.cwd(), "content/formulario-reunion/bridge.js"), "utf8");
  } catch {}
  const from = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  // El 24 y el 31 de diciembre (días de baja actividad, no feriados) no se
  // avisan en el formulario: se agenda normal (pedido de BullsEye, dic-2026).
  // La Alerta de feriados los sigue mostrando.
  const isYearEndEve = (h: { date: string; kind: string }) => h.kind === "low" && /-12-(24|31)$/.test(h.date);
  const holidays = HOLIDAYS.filter((h) => h.date >= from && !isYearEndEve(h)).map((h) => ({
    d: h.date,
    c: COUNTRIES[h.country].name,
    k: h.kind,
    n: h.name,
    ...(h.regions ? { r: h.regions } : {}),
  }));
  // Agendar desde la ficha del Dashboard SDR (?client_id=&sub=&hs=&ct=): datos de la
  // empresa y el contacto leídos de HubSpot; correo y teléfono solo si quien agenda
  // puede trabajar la empresa (SDR dueño, líderes e Ingri).
  let prefill: MeetingPrefill | null = null, prefillError: string | null = null;
  const q = req.nextUrl.searchParams;
  const clientId = q.get("client_id"), hs = q.get("hs");
  if (email && clientId && hs) {
    try {
      const sub = q.get("sub") || null;
      const can = await canWorkCompany(email, clientId, sub, hs).catch(() => false);
      prefill = await meetingPrefill(clientId, sub, hs, q.get("ct") || null, can);
    } catch (e) { prefillError = (e as Error).message || "No se pudieron leer los datos de HubSpot"; }
  }
  const cfg = JSON.stringify({ sdrName, holidays, prefill }).replace(/</g, "\\u003c");
  const inject = bridge
    ? `<script>window.__BE_FORM=${cfg};</script><script>${bridge.replace(/<\/script/gi, "<\\/script")}</script>`
    : "";
  const out = inject ? (html.includes("</body>") ? html.replace("</body>", () => inject + "</body>") : html + inject) : html;

  return NextResponse.json({ html: out, source, sdrName, prefill: prefill ? { empresa: prefill.empresa, contacto: prefill.contacto } : null, prefillError }, { headers: { "Cache-Control": "no-store" } });
}
