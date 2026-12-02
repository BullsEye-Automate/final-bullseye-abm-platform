"use client";

import { useEffect, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import { bars, table, tile } from "@/lib/radarAbm/render";
import { esc, N, P } from "@/lib/radarAbm/engine";
import type { VoiceReport } from "@/lib/radarAbm/server/marketVoice";

// Pulso ABM → Voz del mercado → «Lo que dicen los prospectos en las llamadas»
// (pedido de BullsEye 2-dic-2026). Motivos de las conversaciones de Allo
// agrupados (competidor, equipo interno, sin presupuesto…), quién los dice,
// competidores mencionados y roles que no se interesan. Datos:
// lib/radarAbm/server/marketVoice.ts. Interno y portal del cliente.

const DAYS = [30, 90, 180];
const NEG_C = "var(--g-rej)", POS_C = "var(--g-int)", NEU_C = "var(--s1)";
const color = (k: string) => (k === "interes" ? POS_C : k === "otro" || k === "dato_incorrecto" ? NEU_C : NEG_C);

export default function MarketVoice({ audience, clientId }: { audience: "internal" | "portal"; clientId?: string | null }) {
  const [days, setDays] = useState(90);
  const [data, setData] = useState<VoiceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (audience === "internal" && !clientId) return;
    setData(null); setError(null);
    const url = audience === "internal" ? `/api/radar-abm/voz-mercado?client_id=${clientId}&days=${days}` : `/api/portal/radar/voz-mercado?days=${days}`;
    fetch(url, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? "No se pudo cargar"); setData(j); })
      .catch((e) => setError(e.message));
  }, [audience, clientId, days]);

  if (audience === "internal" && !clientId) return <div className="ra-plain-card text-sm">Elige un cliente.</div>;

  const head = (
    <div className="fbar" style={{ marginBottom: 12 }}>
      <label>Período{" "}
        <select className="ra-select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {DAYS.map((d) => <option key={d} value={d}>Últimos {d} días</option>)}
        </select>
      </label>
    </div>
  );
  if (error) return <div>{head}<p className="note">{error}</p></div>;
  if (!data) return <div>{head}<p className="note"><IconLoader2 size={14} className="inline animate-spin" /> Leyendo las llamadas… (la primera vez puede tardar hasta un minuto)</p></div>;
  if (!data.total) return <div>{head}<p className="note" style={{ marginTop: 0 }}><b>Sin información disponible:</b> no hay llamadas conectadas analizadas en el período (requiere números de Allo asignados al cliente).</p></div>;

  const neg = data.reasons.filter((r) => !["interes", "otro", "dato_incorrecto"].includes(r.key));
  const negN = neg.reduce((a, r) => a + r.n, 0);
  const int = data.reasons.find((r) => r.key === "interes")?.n ?? 0;
  const html = (s: string) => ({ __html: s });

  return (
    <div>
      {head}
      <div className="tiles" dangerouslySetInnerHTML={html(
        tile("Conversaciones analizadas", N(data.classified), `de ${N(data.total)} llamadas conectadas`)
        + tile("Con interés", N(int), P(data.classified ? int / data.classified : 0))
        + tile("Dijeron que no", N(negN), P(data.classified ? negN / data.classified : 0))
        + tile("Motivo principal", neg[0] ? esc(neg[0].label) : "—", neg[0] ? `${N(neg[0].n)} conversaciones` : undefined)
      )} />
      {data.pending > 0 && <p className="note">Faltan {N(data.pending)} llamadas por leer: se completan solas durante el día.</p>}

      <div className="grid2" style={{ marginTop: 14 }}>
        <div className="rcard">
          <h4>Qué responden los prospectos</h4>
          <div dangerouslySetInnerHTML={html(bars(data.reasons.map((r) => ({ l: r.label, v: r.n, c: color(r.key), r: P(r.pct) }))))} />
          <p className="note">Clic en un motivo, abajo, para ver quién lo dice y ejemplos.</p>
        </div>
        <div className="rcard">
          <h4>Con quién trabajan hoy (competidores y proveedores)</h4>
          {data.competitors.length
            ? <div dangerouslySetInnerHTML={html(bars(data.competitors.map((c) => ({ l: c.name, v: c.n, c: NEG_C, tip: c.examples.join(" · ") || c.name }))))} />
            : <p className="note" style={{ marginTop: 0 }}>Ningún prospecto nombró un competidor o proveedor en el período.</p>}
          <p className="note">Empresas que los prospectos nombraron como su proveedor actual. Al pasar el mouse, lo que dijeron.</p>
        </div>
      </div>

      <div className="rcard" style={{ marginTop: 14 }}>
        <h4>Motivos en detalle</h4>
        {data.reasons.map((r) => (
          <details key={r.key} className="ra-fold" open={open === r.key} onToggle={(e) => (e.target as HTMLDetailsElement).open ? setOpen(r.key) : open === r.key && setOpen(null)}>
            <summary><span className="dot" style={{ background: color(r.key), display: "inline-block", width: 8, height: 8, borderRadius: 4, marginRight: 6 }} />{r.label} · {N(r.n)} ({P(r.pct)})</summary>
            <div className="grid2" style={{ marginTop: 8 }}>
              <div>
                <p className="note" style={{ marginTop: 0 }}><b>Áreas que lo dicen:</b> {r.areas.map((a) => `${a.l} (${a.n})`).join(", ") || "—"}</p>
                <p className="note"><b>Cargos más frecuentes:</b> {r.titles.map((a) => `${a.l} (${a.n})`).join(", ") || "—"}</p>
              </div>
              <div>
                {r.examples.length ? (
                  <ul className="note" style={{ marginTop: 0, paddingLeft: 16 }}>
                    {r.examples.map((x, i) => <li key={i}>«{x.d}» <span style={{ opacity: 0.7 }}>— {[x.cargo, x.emp].filter(Boolean).join(", ")}{x.fecha ? ` · ${x.fecha.split("-").reverse().join("/")}` : ""}</span></li>)}
                  </ul>
                ) : <p className="note" style={{ marginTop: 0 }}>Sin ejemplos.</p>}
              </div>
            </div>
          </details>
        ))}
      </div>

      {data.roles.length > 0 && (
        <div className="rcard" style={{ marginTop: 14 }}>
          <h4>Qué roles se interesan y cuáles no</h4>
          <div dangerouslySetInnerHTML={html(table([
            { h: "Área del contacto", f: (r: any) => esc(r.area) },
            { h: "Conversaciones", n: 1, f: (r: any) => N(r.total) },
            { h: "Con interés", n: 1, f: (r: any) => `${N(r.interested)} (${P(r.interested / r.total)})` },
            { h: "No interesados", n: 1, f: (r: any) => `${N(r.notInterested)} (${P(r.notInterested / r.total)})` },
            { h: "No es responsable", n: 1, f: (r: any) => `${N(r.noResp)} (${P(r.noResp / r.total)})` },
          ], data.roles))} />
          <p className="note">Áreas con 3 o más conversaciones. «No es responsable» alto = conviene apuntar a otro cargo; «no interesados» alto = el mensaje no calza con ese rol.</p>
        </div>
      )}

      {data.industries.length > 0 && (
        <div className="rcard" style={{ marginTop: 14 }}>
          <h4>Motivo más repetido por industria</h4>
          <div dangerouslySetInnerHTML={html(table([
            { h: "Industria", f: (r: any) => esc(r.l) },
            { h: "Conversaciones", n: 1, f: (r: any) => N(r.total) },
            { h: "Motivo más repetido", s: 1, f: (r: any) => `${esc(r.top)} (${N(r.topN)})` },
          ], data.industries))} />
        </div>
      )}
      <p className="note">Fuente: transcripciones de las llamadas conectadas de Allo, leídas con IA y agrupadas por motivo. Sin nombres, teléfonos ni correos de los prospectos.</p>
    </div>
  );
}
