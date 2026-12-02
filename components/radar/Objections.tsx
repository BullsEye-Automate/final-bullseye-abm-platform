"use client";

import { useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import { bars, table } from "@/lib/radarAbm/render";
import { esc, N, P } from "@/lib/radarAbm/engine";
import { useVoiceReport } from "./useVoiceReport";

// Pulso ABM → Voz del mercado → §18 Objeciones, desde las conversaciones de
// Allo (2-dic-2026, decisión de BullsEye: la propiedad "Objeción principal"
// de HubSpot no se va a crear). Son los motivos negativos del mismo informe
// de «Lo que dicen los prospectos» (lib/radarAbm/server/marketVoice.ts):
// por qué dicen que no, quién lo dice (área, cargo) y en qué industrias.

const DAYS = [30, 90, 180];
// Lectura breve de cada objeción para el equipo y el cliente
const READ: Record<string, string> = {
  competidor: "Preparar argumentos de complemento o de segundo proveedor y casos de migración.",
  equipo_interno: "Posicionarse como refuerzo del equipo interno, no como reemplazo.",
  sin_presupuesto: "Ofrecer un formato de entrada de menor costo (piloto, diagnóstico acotado).",
  timing: "Acordar fecha de retoma y nutrir con contenido mientras tanto.",
  contrato_vigente: "Registrar la fecha de término del contrato y retomar antes de la renovación.",
  no_responsable: "Pedir la derivación al decisor y revisar los cargos que se prospectan.",
  no_necesidad: "Revisar con el cliente el ICP: parte del mercado no reconoce el problema.",
  no_interes: "Revisar el mensaje de apertura: el rechazo llega sin un motivo concreto.",
};

export default function Objections({ audience, clientId }: { audience: "internal" | "portal"; clientId?: string | null }) {
  const [days, setDays] = useState(90);
  const { data, error } = useVoiceReport(audience, clientId, days);
  if (audience === "internal" && !clientId) return <div className="ra-plain-card text-sm">Elige un cliente.</div>;
  const html = (s: string) => ({ __html: s });
  const head = (
    <div className="ra-vbar" style={{ marginBottom: 12 }}>
      <label>Período{" "}
        <select className="ra-select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {DAYS.map((d) => <option key={d} value={d}>Últimos {d} días</option>)}
        </select>
      </label>
    </div>
  );
  if (error) return <div>{head}<p className="note">{error}</p></div>;
  if (!data) return <div>{head}<p className="note"><IconLoader2 size={14} className="inline animate-spin" /> Leyendo las llamadas…</p></div>;

  const obj = data.reasons.filter((r) => r.neg);
  const tot = obj.reduce((a, r) => a + r.n, 0);
  if (!tot) return <div>{head}<p className="note" style={{ marginTop: 0 }}><b>Sin información disponible:</b> no hay objeciones en las llamadas conectadas del período{data.total ? "" : " (requiere números de Allo asignados al cliente)"}.</p></div>;
  const main = obj[0];
  const noResp = obj.find((r) => r.key === "no_responsable");

  return (
    <div>
      {head}
      <div dangerouslySetInnerHTML={html(table([
        { h: "Objeción", f: (r: any) => esc(r.label) },
        { h: "Cantidad", n: 1, f: (r: any) => N(r.n) },
        { h: "%", n: 1, f: (r: any) => P(r.n / tot) },
        { h: "Áreas", s: 1, f: (r: any) => esc(r.areas.slice(0, 3).map((a: any) => `${a.l} (${a.n})`).join(", ") || "—") },
        { h: "Cargos", s: 1, f: (r: any) => esc(r.titles.slice(0, 3).map((a: any) => `${a.l} (${a.n})`).join(", ") || "—") },
        { h: "Industrias", s: 1, f: (r: any) => esc(r.inds.map((a: any) => `${a.l} (${a.n})`).join(", ") || "—") },
        { h: "Qué hacer", s: 1, f: (r: any) => esc(READ[r.key] ?? "") },
      ], obj))} />
      <div className="ins" style={{ marginTop: 14 }}>
        <div className="in"><span className="ix">→</span><p><b>La principal objeción es «{main.label}» ({P(main.n / tot)} de {N(tot)} objeciones en las llamadas).</b>{main.areas[0] ? ` La dicen sobre todo contactos de ${main.areas[0].l}.` : ""}</p></div>
        {noResp && noResp.n > 0 && <div className="in"><span className="ix">→</span><p><b>«No es la persona responsable» ({N(noResp.n)})</b> habla de a quién llamamos, no de rechazo a la propuesta: conviene revisar los cargos o pedir la derivación al decisor.</p></div>}
      </div>
      {main.examples.length > 0 && (
        <div className="rcard" style={{ marginTop: 14 }}>
          <h4>Lo que dicen («{main.label}»)</h4>
          <ul className="note" style={{ marginTop: 0, paddingLeft: 16 }}>
            {main.examples.map((x, i) => <li key={i}>«{x.d}» <span style={{ opacity: 0.7 }}>— {[x.cargo, x.emp].filter(Boolean).join(", ")}</span></li>)}
          </ul>
        </div>
      )}
      <div className="rcard" style={{ marginTop: 14 }}>
        <h4>Objeciones en las llamadas ({N(tot)})</h4>
        <div dangerouslySetInnerHTML={html(bars(obj.map((r) => ({ l: r.label, v: r.n, c: "var(--g-rej)", r: P(r.n / tot) }))))} />
      </div>
      <p className="note">Fuente: conversaciones de Allo leídas con IA (las mismas de «Lo que dicen los prospectos»). Solo cuentan las llamadas en que el prospecto dio un motivo para no avanzar. Área e industria estimadas con IA cuando el cargo o la empresa no las traen.</p>
    </div>
  );
}
