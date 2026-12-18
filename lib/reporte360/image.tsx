// PNG vertical del Reporte SDR 360 (1080 px de ancho, mismo estilo del
// Reporte SDR de las 13:00 y 18:30). Se dibuja con next/og (Satori), con la
// fuente Outfit de lib/reporteSdr/fonts. Regla de Satori: todo <div> con más
// de un hijo necesita display:flex. La altura se calcula antes de dibujar
// (textos largos se estiman por largo de línea).
import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Level } from "./compute";
import type { Report360Data } from "./data";
import { dayLabel, monthName, shortDay } from "./format";

const W = 1080;
const PAD = 48;
const INNER = W - PAD * 2 - 72; // ancho útil dentro de una tarjeta

const C = {
  bg: "#f4f2fb", navy: "#251762", ink: "#1c1640", mute: "#6b6590", mute2: "#8a84ab",
  line: "#eeecf6", teal: "#14b8a6", teal2: "#0f9488", bar: "#ddd6fe", green: "#16a34a", yellow: "#d97706", red: "#ef4444", mint: "#62E0D8", white: "#ffffff", soft: "#f4f2fb",
};
const LC: Record<Level | "none", string> = { ok: C.green, mid: C.yellow, bad: C.red, none: C.mute2 };

let fontsCache: { name: string; data: ArrayBuffer; weight: 400 | 700 | 800; style: "normal" }[] | null = null;
async function loadFonts() {
  if (fontsCache) return fontsCache;
  const dir = path.join(process.cwd(), "lib/reporteSdr/fonts");
  const read = async (w: 400 | 700 | 800) => {
    const buf = await readFile(path.join(dir, `outfit-latin-${w}-normal.woff`));
    return { name: "Outfit", data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, weight: w, style: "normal" as const };
  };
  fontsCache = await Promise.all([read(400), read(700), read(800)]);
  return fontsCache;
}

// Líneas que ocupa un texto de `size` px en `width` px (Outfit ≈ 0,5 em por carácter).
const linesOf = (text: string, size: number, width: number) => Math.max(1, Math.ceil((text.length * size * 0.52) / width));
const fit = (s: string, max: number) => {
  let t = (s || "—").trim();
  if (t.length > 4 && t === t.toUpperCase()) t = t.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
};
const n = (x: number) => Math.round(x).toLocaleString("es-CL");
const MAX_TODAY = 12;
const DIAG_COLOR: Record<string, string> = { "Falta volumen": C.red, "Sin volumen": C.red, "No contestan": C.yellow, "No convierte": C.yellow, "En ritmo": C.green };

// Alturas de cada bloque (mismas fórmulas que el dibujo).
const CARD_PAD = 34 * 2, TITLE = 44, NOTE = 30, ROW = 50, GAP = 28;
function alertH(a: { text: string; action: string; owner: string }) {
  return 18 + linesOf(a.text, 23, INNER - 40) * 31 + linesOf(`» ${a.action} Responsable: ${a.owner}`, 20, INNER - 40) * 27;
}

// Páginas del PDF: 1 = resumen, alertas y reuniones de hoy; 2 = clientes y
// stock; 3 = SDR por célula y calidad del dato. Sin página = imagen completa.
export type Part = 1 | 2 | 3;
export const PARTS: Part[] = [1, 2, 3];
const SMALL_HEAD = 110;

export function report360Height(r: Report360Data, part?: Part): number {
  const on = (p: Part) => !part || part === p;
  let h = PAD + (!part || part === 1 ? 190 : SMALL_HEAD);
  if (on(1)) {
    h += GAP + 2 * 150 + 18;
    h += GAP + CARD_PAD + TITLE + r.alerts.reduce((s, a) => s + alertH(a), 0) + 56;
    if (r.todayMeetings.length) h += GAP + CARD_PAD + TITLE + NOTE + Math.min(r.todayMeetings.length, MAX_TODAY) * 46 + (r.todayMeetings.length > MAX_TODAY ? 40 : 0);
  }
  if (on(2)) {
    h += GAP + CARD_PAD + TITLE + NOTE + 36 + r.clients.length * ROW + (r.covered.length ? 16 + linesOf(`Meta cubierta: ${r.covered.join(", ")}`, 21, INNER) * 30 : 0);
    const low = r.stock.filter((s) => s.level === "bad" || s.level === "mid");
    const ok = r.stock.filter((s) => s.level === "ok"), none = r.stock.filter((s) => s.level === "none");
    if (r.stock.length) h += GAP + CARD_PAD + TITLE + NOTE + (low.length ? 36 + low.length * 46 : 0) + (ok.length ? 14 + linesOf(ok.map((s) => s.client).join(", ") + " Suficiente (10+ días):", 21, INNER) * 30 : 0) + (none.length ? 10 + linesOf(none.map((s) => s.client).join(", ") + " Sin dato:", 21, INNER) * 30 : 0);
  }
  if (on(3)) {
    h += GAP + CARD_PAD + TITLE + NOTE + 36 + r.cells.reduce((s, c) => s + 54 + c.rows.length * 48, 0);
    const q = qualityLines(r);
    if (q.length) h += GAP + CARD_PAD + TITLE + q.reduce((s, t) => s + 14 + linesOf(t, 21, INNER) * 30, 0);
    h += GAP + 30;
  }
  return h + PAD;
}

function qualityLines(r: Report360Data): string[] {
  const out: string[] = [];
  if (r.quality.pastPending.length) out.push(`Reuniones con fecha pasada que siguen «Pendiente»: ${r.quality.pastPending.map((p) => `${p.sdr} (${fit(p.company, 22)}, ${shortDay(p.date)})`).join(", ")}.`);
  if (r.quality.offAssignment.length) out.push(`Llamadas a clientes que no están en su asignación: ${r.quality.offAssignment.map((o) => `${o.sdr} en ${o.client} (${o.calls})`).join(", ")}. Revisar la pestaña Asignación.`);
  return out;
}

export async function renderReport360Png(r: Report360Data, part?: Part): Promise<Buffer> {
  const H = report360Height(r, part);
  const on = (p: Part) => !part || part === p;
  const T = r.totals;
  const card = { display: "flex", flexDirection: "column" as const, background: C.white, borderRadius: 28, padding: "34px 36px", marginTop: GAP };
  const title = (t: string) => <div style={{ display: "flex", height: TITLE, fontSize: 30, fontWeight: 700, color: C.ink }}>{t}</div>;
  const note = (t: string) => <div style={{ display: "flex", height: NOTE, fontSize: 18, color: C.mute2 }}>{t}</div>;
  const dot = (color: string, size = 16) => <div style={{ display: "flex", width: size, height: size, borderRadius: size / 2, background: color, flexShrink: 0 }} />;
  const head = (t: string, width: number, left = false) => (
    <div style={{ display: "flex", width, justifyContent: left ? "flex-start" : "flex-end", fontSize: 16, fontWeight: 700, color: C.mute2 }}>{t}</div>
  );
  const cell = (t: string, width: number, extra: Record<string, unknown> = {}) => (
    <div style={{ display: "flex", width, justifyContent: "flex-end", fontSize: 22, color: C.ink, ...extra }}>{t}</div>
  );
  const tag = (t: string, color: string) => (
    <div style={{ display: "flex", fontSize: 16, fontWeight: 700, color, background: `${color}1f`, borderRadius: 999, padding: "4px 12px" }}>{t}</div>
  );
  const kpi = (value: string, sub: string, label: string, variant: "plain" | "teal" | "red" = "plain") => (
    <div style={{ display: "flex", flexDirection: "column", width: 483, height: 150, borderRadius: 22, padding: "24px 26px", background: variant === "teal" ? C.teal : C.white, border: variant === "red" ? `3px solid ${C.red}` : "none" }}>
      <div style={{ display: "flex", alignItems: "baseline" }}>
        <span style={{ fontSize: 54, fontWeight: 800, lineHeight: 1, color: variant === "teal" ? C.white : variant === "red" ? C.red : C.ink }}>{value}</span>
        {sub ? <span style={{ fontSize: 26, marginLeft: 10, color: variant === "teal" ? "#e6fffb" : C.mute2 }}>{sub}</span> : null}
      </div>
      <div style={{ display: "flex", fontSize: 20, marginTop: 12, lineHeight: 1.25, color: variant === "teal" ? "#e6fffb" : C.mute }}>{label}</div>
    </div>
  );

  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)}%` : "—");
  const low = r.stock.filter((s) => s.level === "bad" || s.level === "mid");
  const okStock = r.stock.filter((s) => s.level === "ok").map((s) => s.client);
  const noStock = r.stock.filter((s) => s.level === "none").map((s) => s.client);
  const maxCalls = Math.max(1, ...r.cells.flatMap((c) => c.rows.map((x) => x.yesterday)));
  const q = qualityLines(r);

  const el = (
    <div style={{ display: "flex", flexDirection: "column", width: W, height: H, background: C.bg, padding: PAD, fontFamily: "Outfit" }}>
      {!part || part === 1 ? (
      <div style={{ display: "flex", flexDirection: "column", height: 190, borderRadius: 28, padding: "34px 44px", background: C.navy }}>
        <div style={{ display: "flex", fontSize: 22, fontWeight: 700, letterSpacing: 2, color: C.mint }}>BULLSEYE · REPORTE SDR 360</div>
        <div style={{ display: "flex", fontSize: 50, fontWeight: 800, color: C.white, marginTop: 6 }}>{`Meta de reuniones de ${monthName(r.month)}`}</div>
        <div style={{ display: "flex", fontSize: 24, color: "#c9c4e6", marginTop: 6 }}>{`${dayLabel(r.day)} · corte 8:30 hrs · llamadas del ${dayLabel(r.prevDay).toLowerCase()}`}</div>
      </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", height: SMALL_HEAD, borderRadius: 24, padding: "22px 36px", background: C.navy }}>
          <div style={{ display: "flex", fontSize: 20, fontWeight: 700, letterSpacing: 2, color: C.mint }}>{`BULLSEYE · REPORTE SDR 360 · ${part} DE 3`}</div>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 800, color: C.white, marginTop: 6 }}>{`${dayLabel(r.day)} · ${part === 2 ? "Clientes y stock" : "SDR por célula"}`}</div>
        </div>
      )}

      {on(1) ? (
        <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: GAP }}>
        {kpi(n(T.held), `/ ${n(T.goal)}`, `Reuniones realizadas (${pct(T.held, T.goal)} de la meta)`)}
        {kpi(`~${n(T.projected)}`, "", `Proyección al cierre (${pct(T.projected, T.goal)} de la meta)`, "teal")}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18 }}>
        {r.daysLeft > 0
          ? kpi(n(T.toSchedule), "", `Agendamientos que faltan · ${r.daysLeft} ${r.daysLeft === 1 ? "día hábil" : "días hábiles"} (hasta el ${shortDay(r.cutoff)})`, T.toSchedule > 0 ? "red" : "plain")
          : kpi(n(T.missing), "", "Realizadas que faltan · ya pasó el último día para agendar del mes", T.missing > 0 ? "red" : "plain")}
        {kpi(n(T.yesterday), r.daysLeft > 0 ? `/ ~${n(T.need)}` : "", `Llamadas ayer${r.daysLeft > 0 ? " vs necesarias por día" : ""}${T.avg5 != null ? ` · promedio 5 días: ${n(T.avg5)}` : ""}`)}
      </div>

      <div style={card}>
        {title("Alertas y acciones")}
        {r.alerts.length === 0 ? <div style={{ display: "flex", fontSize: 22, color: C.mute }}>Sin alertas hoy.</div> : null}
        {r.alerts.map((a, i) => (
          <div key={`a${i}`} style={{ display: "flex", paddingTop: 12, paddingBottom: 6, borderTop: i ? `1px solid ${C.line}` : "none" }}>
            <div style={{ display: "flex", marginTop: 8, marginRight: 18 }}>{dot(LC[a.level])}</div>
            <div style={{ display: "flex", flexDirection: "column", width: INNER - 40 }}>
              <div style={{ display: "flex", fontSize: 23, lineHeight: 1.35, color: C.ink }}>{a.text}</div>
              <div style={{ display: "flex", flexWrap: "wrap", fontSize: 20, lineHeight: 1.35, color: C.teal2 }}>
                <span>{`» ${a.action}`}</span>
                <span style={{ marginLeft: 8, fontWeight: 700, color: C.ink }}>{`Responsable: ${a.owner}`}</span>
              </div>
            </div>
          </div>
        ))}
        <div style={{ display: "flex", marginTop: 14, paddingTop: 12, borderTop: `1px solid ${C.line}`, fontSize: 20, color: C.mute }}>
          {`Ayer: ${r.yesterday.scheduled} agendamientos nuevos · ${r.yesterday.held} realizadas · ${r.yesterday.noshow} no se presentaron · ${r.yesterday.resch} por reagendar`}
        </div>
      </div>

      {r.todayMeetings.length ? (
        <div style={card}>
          {title(`Reuniones de hoy por confirmar (${r.todayMeetings.length})`)}
          {note("Con estado «Pendiente» en la planilla de reuniones")}
          {r.todayMeetings.slice(0, MAX_TODAY).map((m, i) => (
            <div key={`t${i}`} style={{ display: "flex", alignItems: "center", height: 46, borderTop: `1px solid ${C.line}`, fontSize: 22, color: C.ink }}>
              <span style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{fit(m.sdr, 26)}</span>
              <span style={{ marginLeft: 8, marginRight: 8 }}>·</span>
              <span style={{ whiteSpace: "nowrap" }}>{fit(m.company, 30)}</span>
              <span style={{ marginLeft: 10, fontSize: 18, color: C.mute2, whiteSpace: "nowrap" }}>{fit(m.client, 20)}</span>
            </div>
          ))}
          {r.todayMeetings.length > MAX_TODAY ? <div style={{ display: "flex", height: 40, alignItems: "center", fontSize: 20, color: C.mute }}>{`y ${r.todayMeetings.length - MAX_TODAY} más`}</div> : null}
        </div>
      ) : null}
        </div>
      ) : null}

      {on(2) ? (
        <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={card}>
        {title("Clientes con meta pendiente")}
        {note("Faltan = realizadas que faltan, descontando la asistencia esperada de lo ya agendado. Mín. = llamadas por día")}
        <div style={{ display: "flex", height: 36, alignItems: "center" }}>
          <div style={{ display: "flex", width: 30 }} />
          {head("CLIENTE", 250, true)}{head("META", 70)}{head("REALIZ.", 90)}{head("FALTAN", 90)}{head("AYER / MÍN.", 150)}<div style={{ display: "flex", width: 24 }} />{head("DIAGNÓSTICO", 200, true)}
        </div>
        {r.clients.map((c, i) => (
          <div key={`c${i}`} style={{ display: "flex", alignItems: "center", height: ROW, borderTop: `1px solid ${C.line}` }}>
            <div style={{ display: "flex", width: 30 }}>{dot(LC[c.level])}</div>
            <div style={{ display: "flex", width: 250, fontSize: 22, fontWeight: 700, color: C.ink, whiteSpace: "nowrap" }}>{fit(c.name, 19)}</div>
            {cell(n(c.goal), 70)}
            {cell(String(c.held), 90, { fontWeight: 700 })}
            {cell(String(c.missing), 90, { fontWeight: 800, color: C.teal2 })}
            {cell(r.daysLeft > 0 ? `${n(c.yesterday)} / ${n(c.need)}` : n(c.yesterday), 150, { color: LC[c.level], fontWeight: 700 })}
            <div style={{ display: "flex", width: 24 }} />
            <div style={{ display: "flex", width: 200 }}>{tag(c.diag, DIAG_COLOR[c.diag] ?? C.mute)}</div>
          </div>
        ))}
        {r.covered.length ? (
          <div style={{ display: "flex", flexWrap: "wrap", marginTop: 16, fontSize: 21, lineHeight: 1.4, color: C.ink }}>
            <span style={{ fontWeight: 700, color: C.green, marginRight: 8 }}>Meta cubierta:</span>
            <span>{r.covered.join(", ")}</span>
          </div>
        ) : null}
      </div>

      {r.stock.length ? (
        <div style={card}>
          {title("Stock de contactos para prospección")}
          {note("Días hábiles de contactos sin gestionar al ritmo actual de los SDR (Centro de prospección)")}
          {low.length ? (
            <div style={{ display: "flex", height: 36, alignItems: "center" }}>
              {head("CLIENTE", 330, true)}{head("SIN GESTIONAR", 200)}{head("DÍAS", 130)}<div style={{ display: "flex", width: 40 }} />{head("PRIORIDAD", 200, true)}
            </div>
          ) : null}
          {low.map((s, i) => (
            <div key={`s${i}`} style={{ display: "flex", alignItems: "center", height: 46, borderTop: `1px solid ${C.line}` }}>
              <div style={{ display: "flex", width: 330, fontSize: 22, fontWeight: 700, color: C.ink }}>{fit(s.client, 24)}</div>
              {cell(n(s.sinGestion), 200)}
              {cell(s.days == null ? "—" : String(s.days).replace(".", ","), 130, { fontWeight: 800 })}
              <div style={{ display: "flex", width: 40 }} />
              <div style={{ display: "flex", width: 200 }}>{tag(s.level === "bad" ? "Cargar ya" : "Cargar pronto", LC[s.level])}</div>
            </div>
          ))}
          {okStock.length ? (
            <div style={{ display: "flex", flexWrap: "wrap", marginTop: 14, fontSize: 21, lineHeight: 1.4, color: C.ink }}>
              <span style={{ fontWeight: 700, color: C.green, marginRight: 8 }}>Suficiente (10+ días):</span><span>{okStock.join(", ")}</span>
            </div>
          ) : null}
          {noStock.length ? (
            <div style={{ display: "flex", flexWrap: "wrap", marginTop: 10, fontSize: 21, lineHeight: 1.4, color: C.mute2 }}>
              <span style={{ fontWeight: 700, marginRight: 8 }}>Sin dato:</span><span>{noStock.join(", ")}</span>
            </div>
          ) : null}
        </div>
      ) : null}
        </div>
      ) : null}

      {on(3) ? (
        <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={card}>
        {title("SDR: llamadas de ayer vs mínimo diario")}
        {note(`Mínimo con tope de 100 por SDR${r.deficit > 0 ? ` (déficit a redistribuir: ${n(r.deficit)})` : ""}. Foco = clientes con mayor brecha (ayer / mín.)`)}
        <div style={{ display: "flex", height: 36, alignItems: "center" }}>
          {head("SDR", 250, true)}<div style={{ display: "flex", width: 170 }} />{head("AYER", 80)}{head("MÍN.", 90)}<div style={{ display: "flex", width: 24 }} />{head("FOCO", 290, true)}
        </div>
        {r.cells.map((cel, ci) => (
          <div key={`cel${ci}`} style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", height: 54, background: C.soft, borderRadius: 12, padding: "0 14px", marginTop: 6 }}>
              <span style={{ fontSize: 22, fontWeight: 800, color: C.navy }}>{cel.name}</span>
              <span style={{ fontSize: 19, color: C.mute, marginLeft: 12 }}>{`${n(cel.yesterday)} llamadas ayer de ${n(cel.min)} mínimas`}</span>
            </div>
            {cel.rows.map((s, i) => (
              <div key={`sd${ci}-${i}`} style={{ display: "flex", alignItems: "center", height: 48, borderBottom: `1px solid ${C.line}` }}>
                <div style={{ display: "flex", width: 250, fontSize: 22, fontWeight: 700, color: C.ink, whiteSpace: "nowrap" }}>{fit(s.name, 21)}</div>
                <div style={{ display: "flex", width: 170 }}>
                  <div style={{ display: "flex", height: 16, borderRadius: 6, background: C.bar, width: Math.max(4, (s.yesterday / maxCalls) * 150) }} />
                </div>
                {cell(String(s.yesterday), 80, { fontWeight: 800, color: LC[s.level] })}
                {cell(`${s.min}${s.raw > s.min ? "+" : ""}`, 90)}
                <div style={{ display: "flex", width: 24 }} />
                <div style={{ display: "flex", width: 290, fontSize: 17, color: C.mute, whiteSpace: "nowrap" }}>{fit(s.focus.map((f) => `${f.client} ${f.calls}/${f.min}`).join(", ") || "—", 34)}</div>
              </div>
            ))}
          </div>
        ))}
      </div>

      {q.length ? (
        <div style={card}>
          {title("Calidad del dato")}
          {q.map((t, i) => (
            <div key={`q${i}`} style={{ display: "flex", marginTop: 14, fontSize: 21, lineHeight: 1.4, color: C.ink }}>{t}</div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", justifyContent: "center", marginTop: GAP, fontSize: 18, color: C.mute2 }}>
        Fuentes: Allo, planilla de metas y reuniones, Centro de prospección · portal.bullseye-abm.com
      </div>
        </div>
      ) : null}
    </div>
  );

  const img = new ImageResponse(el, { width: W, height: H, fonts: await loadFonts() });
  return Buffer.from(await img.arrayBuffer());
}
