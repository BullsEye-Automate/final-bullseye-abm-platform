"use client";

import { useEffect, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";

// Inicio del Centro de prospección (dic-2026, pedido de BullsEye): tablero con
// el estilo del panel de instrumentos de Pulso ABM → Reuniones (tarjeta oscura,
// velocímetros). Un velocímetro por prospectora con su meta de la semana, el
// «combustible» de cada cliente (empresas aprobadas esperando contactos) y los
// «boxes» (lo que está esperando a alguien). Datos: /api/centro/inicio.

type Prosp = { email: string; nombre: string; meta: number; logrado: number; clientes: number; sinGestion: number; entregados: number };
type Cli = { fichaId: string; nombre: string; meta: number; logrado: number; pendientes: number; pocos: number };
type Data = { semana: string; prospectoras: Prosp[]; clientes: Cli[]; alertas: { solicitudesEnCola: number; solicitudesPorAprobar: number; contactosPorRevisar: number; propuestasSinRespuesta: number } };

const TEAL = "#62E0D8", NAVY = "#0b1640", SOFT = "#cfe9ff";

// Avance esperado a hoy (lunes a viernes)
function expectedShare(semana: string): number {
  const start = new Date(`${semana}T12:00:00Z`).getTime();
  const today = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())}T12:00:00Z`).getTime();
  const d = Math.floor((today - start) / 86400_000) + 1; // día de la semana (1 = lunes)
  return Math.max(0, Math.min(1, Math.min(d, 5) / 5));
}

function Gauge({ value, expected, label }: { value: number | null; expected: number; label: string }) {
  const cx = 110, cy = 112, r = 86, a0 = 150, span = 240;
  const pt = (deg: number, rr: number) => { const t = (deg * Math.PI) / 180; return [cx + rr * Math.cos(t), cy + rr * Math.sin(t)]; };
  const arc = (from: number, to: number, rr: number) => { const [x1, y1] = pt(from, rr), [x2, y2] = pt(to, rr); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${rr} ${rr} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
  const pct = value == null ? null : Math.max(0, Math.min(1, value));
  const [nx, ny] = pt(a0 + span * (pct ?? 0), r - 22);
  const [ex1, ey1] = pt(a0 + span * expected, r + 6), [ex2, ey2] = pt(a0 + span * expected, r - 14);
  const ticks = Array.from({ length: 11 }, (_, i) => {
    const d = a0 + (span * i) / 10, [x1, y1] = pt(d, r - 4), [x2, y2] = pt(d, r - (i % 5 ? 12 : 18));
    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={SOFT} strokeWidth={i % 5 ? 1.2 : 2} opacity={0.8} />;
  });
  return (
    <svg viewBox="0 0 220 200" style={{ width: "100%", maxWidth: 220 }} role="img" aria-label={`${label}: ${pct == null ? "sin meta" : Math.round(pct * 100) + "%"}`}>
      <path d={arc(a0, a0 + span, r + 8)} fill="none" stroke={TEAL} strokeOpacity={0.18} strokeWidth={3} />
      <path d={arc(a0, a0 + span, r)} fill="none" stroke="#1d3a7a" strokeWidth={10} strokeLinecap="round" />
      {pct ? <path d={arc(a0, a0 + span * pct, r)} fill="none" stroke={pct + 0.001 >= expected ? TEAL : "#ffb547"} strokeWidth={10} strokeLinecap="round" /> : null}
      {ticks}
      <line x1={ex1} y1={ey1} x2={ex2} y2={ey2} stroke="#fff" strokeWidth={2.5} opacity={0.9}><title>Esperado a hoy: {Math.round(expected * 100)}%</title></line>
      {pct != null && <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#ffb547" strokeWidth={3.5} strokeLinecap="round" />}
      <circle cx={cx} cy={cy} r={8} fill={NAVY} stroke={TEAL} strokeWidth={2.5} />
      <rect x={cx - 34} y={cy + 34} width={68} height={28} rx={6} fill={NAVY} stroke={TEAL} strokeOpacity={0.5} />
      <text x={cx} y={cy + 54} textAnchor="middle" fontSize={17} fontWeight={700} fill="#fff">{pct == null ? "—" : `${Math.round((value ?? 0) * 100)}%`}</text>
    </svg>
  );
}

const panel: React.CSSProperties = {
  background: "radial-gradient(120% 140% at 0% 0%, #1b2f72 0%, #0f1d4f 55%, #0a1440 100%)", color: "#fff", borderRadius: 16,
  padding: "18px 20px", marginBottom: 16, boxShadow: "0 10px 30px rgba(10,20,64,.35)", border: "1px solid rgba(98,224,216,.25)", maxWidth: 1640,
};
const cell: React.CSSProperties = { background: "rgba(255,255,255,.04)", border: "1px solid rgba(98,224,216,.15)", borderRadius: 12, padding: 12, minWidth: 0 };
const lbl: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: TEAL, textTransform: "uppercase", letterSpacing: ".6px" };
const sub: React.CSSProperties = { fontSize: 11.5, color: SOFT, opacity: 0.85 };

export default function CentroInicio({ onGo }: { onGo: (tab: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/centro/inicio", { cache: "no-store" }).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setData(j);
    }).catch((e) => setError((e as Error).message));
  }, []);

  if (error) return <div className="card p-4 text-sm text-error-fg mb-4" style={{ maxWidth: 1640 }}>No se pudo cargar el tablero: {error}</div>;
  if (!data) return <div className="card p-4 text-sm text-ink-muted flex items-center gap-2 mb-4" style={{ maxWidth: 1640 }}><IconLoader2 size={15} className="animate-spin" /> Cargando el tablero de la semana…</div>;

  const exp = expectedShare(data.semana);
  const tot = data.prospectoras.reduce((s, p) => ({ meta: s.meta + p.meta, logrado: s.logrado + p.logrado }), { meta: 0, logrado: 0 });
  const maxMeta = Math.max(1, ...data.clientes.map((c) => Math.max(c.meta, c.logrado)));
  const A = data.alertas;
  const boxes: { t: string; n: number; go: string; warn?: boolean }[] = [
    { t: "Solicitudes en cola", n: A.solicitudesEnCola, go: "centro" },
    { t: "Solicitudes por aprobar", n: A.solicitudesPorAprobar, go: "centro", warn: true },
    { t: "Contactos por revisar", n: A.contactosPorRevisar, go: "contactos", warn: A.contactosPorRevisar > 50 },
    { t: "Propuestas sin respuesta > 7 días", n: A.propuestasSinRespuesta, go: "empresas", warn: true },
  ];
  const fecha = new Date(`${data.semana}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short" });

  return (
    <div style={panel}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <b style={{ fontSize: 17 }}>Panel de instrumentos · Semana del {fecha}</b>
        <span style={sub}>{tot.logrado} de {tot.meta} empresas del plan · esperado a hoy {Math.round(exp * 100)}% (marca blanca)</span>
      </div>

      {data.prospectoras.length ? (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(220px, 1fr))`, gap: 14, marginBottom: 14 }}>
          {data.prospectoras.map((p) => (
            <div key={p.email} style={{ ...cell, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
              <span style={lbl}>{p.nombre}</span>
              <Gauge value={p.meta ? p.logrado / p.meta : null} expected={exp} label={p.nombre} />
              <span style={sub}>{p.logrado} de {p.meta} empresas · {p.clientes} cliente{p.clientes === 1 ? "" : "s"}{p.entregados ? ` · ${p.entregados} cerrado${p.entregados === 1 ? "" : "s"}` : ""}{p.sinGestion ? ` · ${p.sinGestion} sin gestión` : ""}</span>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ ...cell, marginBottom: 14 }}><span style={sub}>La semana aún no tiene plan aprobado. Revísalo en «Plan y solicitudes» → Plan semanal.</span></div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", gap: 14 }} className="cp-inicio-grid">
        <div style={cell}>
          <div style={{ ...lbl, marginBottom: 8 }}>Clientes de la semana · combustible</div>
          {data.clientes.length ? data.clientes.map((c) => (
            <div key={c.fichaId} style={{ display: "grid", gridTemplateColumns: "minmax(110px, 160px) 1fr auto", gap: 10, alignItems: "center", padding: "5px 0" }}>
              <span style={{ fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={c.nombre}>{c.nombre}</span>
              <div style={{ position: "relative", height: 12, background: "rgba(255,255,255,.08)", borderRadius: 6 }} title={`${c.logrado} de ${c.meta} empresas`}>
                <div style={{ position: "absolute", inset: 0, width: `${(c.meta / maxMeta) * 100}%`, background: "rgba(98,224,216,.18)", borderRadius: 6 }} />
                <div style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: `${(Math.min(c.logrado, maxMeta) / maxMeta) * 100}%`, background: TEAL, borderRadius: 6 }} />
              </div>
              <span style={{ ...sub, whiteSpace: "nowrap" }} title="Empresas aprobadas por el cliente que esperan búsqueda de contactos (y con pocos contactos)">
                {c.logrado}/{c.meta} · ⛽ {c.pendientes}{c.pocos ? ` (+${c.pocos} pocos)` : ""}
              </span>
            </div>
          )) : <span style={sub}>Sin clientes en el plan de esta semana.</span>}
        </div>
        <div style={cell}>
          <div style={{ ...lbl, marginBottom: 8 }}>Boxes · esperando</div>
          <div style={{ display: "grid", gap: 8 }}>
            {boxes.map((b) => (
              <button key={b.t} onClick={() => onGo(b.go)} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, background: "rgba(255,255,255,.05)", border: `1px solid ${b.n && b.warn ? "rgba(255,181,71,.6)" : "rgba(98,224,216,.2)"}`, borderRadius: 10, padding: "8px 10px", color: "#fff", cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                <span style={{ fontSize: 13 }}>{b.t}</span>
                <b style={{ fontSize: 18, color: b.n && b.warn ? "#ffb547" : TEAL }}>{b.n}</b>
              </button>
            ))}
          </div>
        </div>
      </div>
      <style>{`@media (max-width: 760px) { .cp-inicio-grid { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}
