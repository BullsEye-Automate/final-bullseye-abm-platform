"use client";

import { useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import { bars } from "@/lib/radarAbm/render";
import { N, P } from "@/lib/radarAbm/engine";
import { useVoiceReport } from "./useVoiceReport";

// Pulso ABM → Voz del mercado → §19 Señales de interés, desde las llamadas de
// Allo (2-dic-2026, decisión de BullsEye: la propiedad "Señal de interés" de
// HubSpot no se va a crear). Las señales las detecta la IA que lee cada
// llamada conectada (allo_call_signals: presupuesto, evaluación de
// proveedores, necesidad futura, licitación…), sin los rechazos. A la derecha
// sigue el % de conversaciones con señal positiva del informe (posHtml /
// indHtml, de render.ts).

const DAYS = [30, 90, 180];

export default function InterestSignals({ audience, clientId, posHtml, indHtml }: { audience: "internal" | "portal"; clientId?: string | null; posHtml: string; indHtml: string }) {
  const [days, setDays] = useState(90);
  const [open, setOpen] = useState<string | null>(null);
  const { data, error } = useVoiceReport(audience, clientId, days);
  const html = (s: string) => ({ __html: s });

  let left: React.ReactNode;
  if (audience === "internal" && !clientId) left = <p className="note" style={{ marginTop: 0 }}>Elige un cliente.</p>;
  else if (error) left = <p className="note" style={{ marginTop: 0 }}>{error}</p>;
  else if (!data) left = <p className="note" style={{ marginTop: 0 }}><IconLoader2 size={14} className="inline animate-spin" /> Leyendo las llamadas…</p>;
  else if (!data.interest.length) left = <p className="note" style={{ marginTop: 0 }}><b>Sin información disponible:</b> no hay señales de interés en las llamadas conectadas del período{data.total ? "" : " (requiere números de Allo asignados al cliente)"}.</p>;
  else left = (
    <>
      <p className="note" style={{ marginTop: 0 }}>{N(data.interestCalls)} de {N(data.total)} llamadas conectadas ({P(data.total ? data.interestCalls / data.total : 0)}) dejaron al menos una señal.</p>
      <div dangerouslySetInnerHTML={html(bars(data.interest.map((s) => ({ l: s.label, v: s.n, c: "var(--g-int)" }))))} />
      {data.interest.map((s) => s.examples.length > 0 && (
        <details key={s.key} className="ra-fold" open={open === s.key} onToggle={(e) => (e.target as HTMLDetailsElement).open ? setOpen(s.key) : open === s.key && setOpen(null)}>
          <summary>{s.label} · {N(s.n)}</summary>
          <ul className="note" style={{ marginTop: 6, paddingLeft: 16 }}>
            {s.examples.map((x, i) => <li key={i}>«{x.d}» <span style={{ opacity: 0.7 }}>— {[x.cargo, x.emp].filter(Boolean).join(", ")}</span></li>)}
          </ul>
        </details>
      ))}
    </>
  );

  return (
    <div>
      <div className="grid2">
        <div className="rcard">
          <h4>Señales de interés en las llamadas{data ? ` (${N(data.interest.reduce((a, s) => a + s.n, 0))})` : ""}</h4>
          <div className="ra-vbar" style={{ margin: "4px 0 10px" }}>
            <label>Período{" "}
              <select className="ra-select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {DAYS.map((d) => <option key={d} value={d}>Últimos {d} días</option>)}
              </select>
            </label>
          </div>
          {left}
          <p className="note">Fuente: conversaciones de Allo leídas con IA. Una llamada puede dejar más de una señal.</p>
        </div>
        <div dangerouslySetInnerHTML={html(posHtml)} />
      </div>
      <div dangerouslySetInnerHTML={html(indHtml)} />
    </div>
  );
}
