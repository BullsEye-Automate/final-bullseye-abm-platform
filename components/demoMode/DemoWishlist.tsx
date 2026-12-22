"use client";

import { useState } from "react";
import {
  IconSparkles, IconClock, IconHeart, IconSend, IconEyeOff, IconCheck, IconX, IconLoader2, IconExternalLink,
} from "@tabler/icons-react";

// Modo Demo → Pulso ABM → Cuentas objetivo → Wishlist: el flujo completo de la
// wishlist con empresas reales y datos de ejemplo. La IA recomienda empresas
// con su fit y la razón, el equipo las propone y el cliente las aprueba o
// rechaza. Todo pasa en el navegador: no consulta ni guarda nada.

type Reco = { name: string; domain: string; fit: number; reason: string; facts: [string, string][] };

const r = (name: string, domain: string, fit: number, reason: string, pais: string, ind: string, emp: string, signal: string): Reco => ({
  name, domain, fit, reason, facts: [["País", pais], ["Industria", ind], ["Empleados", emp], ["Señal", signal]],
});

// Primera tanda en pantalla y dos tandas más con «Generar más»
const BATCHES: Reco[][] = [
  [
    r("Banco Falabella", "bancofalabella.cl", 93, "Banco grande en Chile con alto volumen de atención a clientes y un plan de automatización en curso: calza con el ICP en tamaño, industria y área.", "Chile", "Servicios Financieros", "5.000+", "Busca un Gerente de Transformación Digital"),
    r("Banmédica", "banmedica.cl", 84, "Red de salud con procesos de back office intensivos y proyectos de digitalización de la atención; los tres roles del ICP existen.", "Chile", "Salud", "10.000+", "Anunció su plan digital 2027"),
    r("AES Andes", "aesandes.cl", 86, "Generadora con operación en tres países y un área de innovación activa: buen calce con operaciones y TI.", "Chile", "Minería y Energía", "1.000–5.000", "Nuevo Head de Innovación"),
    r("Gloria", "grupogloria.com", 83, "Grupo de consumo masivo con plantas en Perú que está integrando sistemas heredados: necesidad típica del cliente.", "Perú", "Consumo masivo", "10.000+", "Licita una plataforma de datos"),
    r("Caja Arequipa", "cajaarequipa.pe", 80, "Entidad financiera mediana con crecimiento en canales digitales y un equipo de TI chico: perfil que suele contratar apoyo externo.", "Perú", "Servicios Financieros", "1.000–5.000", "Lanzó su app de créditos"),
    r("Banco Caja Social", "bancocajasocial.com", 82, "Banco colombiano con foco en eficiencia operativa y atención; tiene gerencia de transformación digital.", "Colombia", "Servicios Financieros", "5.000+", "Busca automatizar su contact center"),
    r("Carozzi", "carozzi.cl", 81, "Consumo masivo con varias plantas y un proyecto de analítica operativa: calza con la necesidad de datos para operaciones.", "Chile", "Consumo masivo", "5.000+", "Proyecto de analítica en planta"),
    r("Cruz Verde", "cruzverde.cl", 78, "Cadena de farmacias con mucha operación de tiendas y logística; el área de operaciones es el punto de entrada.", "Chile", "Salud", "10.000+", "Expansión de su canal digital"),
    r("Cementos Pacasmayo", "cementospacasmayo.com.pe", 76, "Industrial grande en Perú con proyectos de eficiencia de procesos; buen calce de tamaño y país.", "Perú", "Construcción", "1.000–5.000", "Nueva gerencia de operaciones"),
  ],
  [
    r("Enel Colombia", "enel.com.co", 88, "Distribuidora con alto volumen de atención y proyectos de automatización de back office: calce alto con el ICP.", "Colombia", "Servicios básicos", "5.000+", "Proyecto de agentes de IA en atención"),
    r("Transelec", "transelec.cl", 85, "Transmisora eléctrica con área de innovación y operaciones críticas: necesita integrar sistemas y datos de operación.", "Chile", "Minería y Energía", "1.000–5.000", "Plan de digitalización de subestaciones"),
    r("Inretail Perú", "inretail.pe", 81, "Holding de retail y farmacias con proyectos de transformación digital en varias marcas.", "Perú", "Retail", "10.000+", "Unifica plataformas de sus marcas"),
    r("Banco Pichincha Perú", "pichincha.pe", 79, "Banco mediano en crecimiento con foco en eficiencia operativa; perfil que contrata equipos externos.", "Perú", "Servicios Financieros", "1.000–5.000", "Renueva su core bancario"),
    r("Engie Chile", "engie.cl", 77, "Energía con operación distribuida y un área de transformación digital; buen calce con operaciones.", "Chile", "Minería y Energía", "1.000–5.000", "Busca proveedores de automatización"),
    r("Colanta", "colanta.com", 74, "Cooperativa láctea grande en Colombia con procesos manuales en logística y planta.", "Colombia", "Consumo masivo", "5.000+", "Proyecto de trazabilidad"),
  ],
  [
    r("Sodimac", "sodimac.cl", 83, "Retail grande con operación de tiendas y centros de distribución; el área de operaciones prioriza automatizar.", "Chile", "Retail", "10.000+", "Nuevo centro de distribución"),
    r("Belcorp", "belcorp.biz", 80, "Consumo masivo con venta directa en varios países y proyectos de datos comerciales.", "Perú", "Consumo masivo", "5.000+", "Busca un Head de Datos"),
    r("Colombia Telecomunicaciones", "telefonica.co", 78, "Operadora con alto volumen de atención y proyectos de agentes de IA en canales digitales.", "Colombia", "Telecomunicaciones", "5.000+", "Licitación de atención automatizada"),
    r("Fundación Santa Fe de Bogotá", "fsfb.org.co", 75, "Hospital grande con procesos administrativos intensivos y un área de innovación activa.", "Colombia", "Salud", "1.000–5.000", "Digitaliza la admisión de pacientes"),
    r("Lipigas", "lipigas.cl", 72, "Distribuidora de energía en tres países del ICP con un plan de eficiencia en su operación logística.", "Chile", "Minería y Energía", "1.000–5.000", "Optimiza su logística de reparto"),
    r("Coordinadora", "coordinadora.com", 70, "Logística grande en Colombia; su operación de atención y seguimiento es candidata a automatizar.", "Colombia", "Transporte", "5.000+", "Proyecto de atención por WhatsApp"),
  ],
];

// Ya propuestas al cliente, esperando su aprobación
const PENDING: Reco[] = [
  r("Banco Santander Chile", "santander.cl", 88, "Banco líder en Chile con un programa de automatización de procesos aprobado para 2027.", "Chile", "Servicios Financieros", "10.000+", "Programa de automatización 2027"),
  r("Ripley", "ripley.cl", 84, "Retail y banco con operación en Chile y Perú; busca reducir tiempos de atención con IA.", "Chile", "Retail", "10.000+", "Busca agentes de IA para atención"),
  r("Davivienda", "davivienda.com", 82, "Banco grande en Colombia con gerencia de transformación digital y presupuesto para 2027.", "Colombia", "Servicios Financieros", "10.000+", "Nuevo CIO"),
  r("Mibanco", "mibanco.com.pe", 79, "Banco de microfinanzas con mucha operación en terreno: automatizar el back office es prioridad.", "Perú", "Servicios Financieros", "10.000+", "Digitaliza su originación de créditos"),
  r("Colbún", "colbun.cl", 74, "Generadora con área de innovación y proyectos de datos de operación.", "Chile", "Minería y Energía", "1.000–5.000", "Plan de analítica operativa"),
  r("Celsia", "celsia.com", 72, "Energía en Colombia con foco en eficiencia de procesos y nuevos canales digitales.", "Colombia", "Minería y Energía", "1.000–5.000", "Renueva su canal de clientes"),
];

// Aprobadas por el cliente en las últimas semanas
const APPROVED: (Reco & { status: string })[] = [
  { ...r("Banco BICE", "bice.cl", 86, "Banco mediano con foco en eficiencia y un área de innovación.", "Chile", "Servicios Financieros", "1.000–5.000", ""), status: "Contactos encontrados" },
  { ...r("Metrogas", "metrogas.cl", 81, "Distribuidora con alto volumen de atención a clientes.", "Chile", "Servicios básicos", "1.000–5.000", ""), status: "En prospección" },
  { ...r("Quala", "quala.com.co", 79, "Consumo masivo con varias plantas y proyectos de datos.", "Colombia", "Consumo masivo", "5.000+", ""), status: "En prospección" },
  { ...r("Auna", "auna.org", 77, "Red de salud en Perú y Colombia con procesos administrativos intensivos.", "Perú", "Salud", "10.000+", ""), status: "Recibida por prospección" },
];

const DISCARD_REASONS = ["Ya es cliente del cliente", "Está en su exclusión / no contactar", "Ya trabajada o repetida", "No calza con el ICP (tamaño, industria, país)", "Otro"];

function fitStyle(score: number) {
  if (score >= 80) return { bg: "rgba(34,197,94,0.12)", fg: "#15803d", label: "Fit alto" };
  if (score >= 60) return { bg: "rgba(98,224,216,0.18)", fg: "#0f766e", label: "Fit probable" };
  return { bg: "rgba(245,158,11,0.14)", fg: "#b45309", label: "Fit dudoso" };
}

function FitBadge({ fit }: { fit: number }) {
  const f = fitStyle(fit);
  return (
    <div className="text-right shrink-0 rounded-xl px-2.5 py-1" style={{ background: f.bg, color: f.fg }}>
      <div className="text-lg font-bold leading-tight">{fit}%</div>
      <div className="text-[10px] font-medium">{f.label}</div>
    </div>
  );
}

function CardHead({ c }: { c: Reco }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-2">
      <div className="min-w-0">
        <h3 className="font-semibold text-[15px] truncate" style={{ color: "#251762" }}>{c.name}</h3>
        <span className="text-xs text-gray-500 inline-flex items-center gap-1">{c.domain} <IconExternalLink size={11} /></span>
      </div>
      <FitBadge fit={c.fit} />
    </div>
  );
}

function Facts({ c }: { c: Reco }) {
  return (
    <dl className="text-xs space-y-1 mb-3">
      {c.facts.filter(([, v]) => v).map(([l, v]) => (
        <div key={l} className="flex gap-2">
          <dt className="text-gray-400 shrink-0 w-24 truncate">{l}</dt>
          <dd className="text-gray-700 line-clamp-2">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function RecoCard({ c, onPropose, onDiscard }: { c: Reco; onPropose: () => void; onDiscard: () => void }) {
  const [done, setDone] = useState<"p" | "d" | null>(null);
  const [asking, setAsking] = useState(false);
  const [motivo, setMotivo] = useState("");
  const propose = () => { setDone("p"); setTimeout(onPropose, 700); };
  const discard = () => {
    if (!asking) return setAsking(true);
    if (!motivo) return;
    setDone("d");
    setTimeout(onDiscard, 400);
  };
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col">
      <CardHead c={c} />
      <p className="text-[13px] text-gray-700 leading-relaxed mb-3">{c.reason}</p>
      <Facts c={c} />
      <div className="mt-auto">
        {asking && !done && (
          <div className="rounded-xl border border-gray-200 p-2.5 mb-2 space-y-2">
            <div className="text-xs font-medium text-gray-700">¿Por qué la descartas?</div>
            <select value={motivo} onChange={(e) => setMotivo(e.target.value)} className="w-full text-sm border border-gray-200 rounded-lg px-2 py-1.5">
              <option value="">Elige un motivo…</option>
              {DISCARD_REASONS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <button onClick={() => setAsking(false)} className="text-xs text-gray-500">Cancelar</button>
          </div>
        )}
        <div className="flex gap-2">
          <button onClick={propose} disabled={!!done}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-80"
            style={{ background: done === "p" ? "#16a34a" : "#251762" }}>
            {done === "p" ? <><IconCheck size={15} /> Propuesta</> : <><IconSend size={15} /> Proponer al cliente</>}
          </button>
          <button onClick={discard} disabled={!!done || (asking && !motivo)}
            className="flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-sm border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-60">
            {done === "d" ? "Descartada" : <><IconEyeOff size={15} /> {asking ? "Confirmar" : "Descartar"}</>}
          </button>
        </div>
      </div>
    </div>
  );
}

type Tab = "ai" | "proposals" | "approved";

export default function DemoWishlist() {
  const [tab, setTab] = useState<Tab>("ai");
  const [batch, setBatch] = useState(1);
  const [recos, setRecos] = useState<Reco[]>(BATCHES[0]);
  const [pending, setPending] = useState<Reco[]>(PENDING);
  const [approved, setApproved] = useState<(Reco & { status: string })[]>(APPROVED);
  const [gen, setGen] = useState<{ got: number; scanned: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // «Generar más»: la IA revisa empresas y muestra solo las de fit 60%+
  function generate() {
    const next = BATCHES[batch];
    if (!next) return;
    setGen({ got: 0, scanned: 0 });
    let k = 0;
    const tick = setInterval(() => {
      k++;
      setGen({ got: Math.min(next.length, k), scanned: k * 4 + 3 });
      if (k >= next.length) {
        clearInterval(tick);
        setTimeout(() => { setRecos((x) => [...x, ...next]); setBatch((b) => b + 1); setGen(null); }, 400);
      }
    }, 450);
  }
  const propose = (c: Reco) => { setRecos((x) => x.filter((y) => y.name !== c.name)); setPending((x) => [c, ...x]); };
  const proposeAll = () => { setPending((x) => [...recos, ...x]); setRecos([]); setTab("proposals"); };
  const decide = (c: Reco, ok: boolean) => {
    setBusy(c.name);
    setTimeout(() => {
      setPending((x) => x.filter((y) => y.name !== c.name));
      if (ok) setApproved((x) => [{ ...c, status: "Recibida por prospección" }, ...x]);
      setBusy(null);
    }, 500);
  };
  const sorted = [...recos].sort((a, b) => b.fit - a.fit);
  const count = (n: number) => (n ? ` (${n})` : "");
  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: "ai", label: `Recomendadas por IA${count(recos.length)}`, icon: <IconSparkles size={16} /> },
    { key: "proposals", label: `Pendientes de aprobación${count(pending.length)}`, icon: <IconClock size={16} /> },
    { key: "approved", label: `Aprobadas para prospectar${count(approved.length)}`, icon: <IconHeart size={16} /> },
  ];

  return (
    <div>
      <div className="flex gap-1 border-b border-gray-200 mb-6 overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm border-b-2 -mb-px whitespace-nowrap ${tab === t.key ? "border-[#251762] text-[#251762] font-medium" : "border-transparent text-gray-500"}`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {tab === "ai" && (
        <div>
          <div className="bg-white rounded-2xl border border-gray-100 p-5 mb-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="font-semibold flex items-center gap-2" style={{ color: "#251762" }}>
                  <IconSparkles size={18} style={{ color: "#62E0D8" }} /> Recomendaciones según el ICP del cliente
                </h2>
                <p className="text-xs text-gray-500 mt-1 max-w-xl">
                  La IA analiza el perfil de cliente ideal y muestra solo empresas con fit de 60% o más, con la razón. Nunca incluye empresas de la lista de exclusión ni las que ya se trabajan. Propón al cliente las que sirvan: las verá en su portal para aprobar o rechazar.
                </p>
              </div>
              {!gen && batch < BATCHES.length && (
                <button onClick={generate} className="px-4 py-2 rounded-xl text-white text-sm font-medium" style={{ background: "#251762" }}>
                  {recos.length ? "Generar más" : "Generar recomendaciones"}
                </button>
              )}
            </div>
            {gen && (
              <div className="mt-4">
                <div className="flex items-center gap-1.5 text-xs text-gray-600 mb-1.5">
                  <IconLoader2 className="animate-spin" size={14} />
                  {gen.got} de {BATCHES[batch].length} empresas con buen fit · {gen.scanned} analizadas
                </div>
                <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${(gen.got / BATCHES[batch].length) * 100}%`, background: "#62E0D8" }} />
                </div>
              </div>
            )}
          </div>
          {recos.length > 0 && !gen && (
            <div className="flex items-center justify-end mb-3">
              <button onClick={proposeAll} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-white" style={{ background: "#251762" }}>
                <IconSend size={13} /> Proponer todas al cliente ({recos.length})
              </button>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {sorted.map((c) => (
              <RecoCard key={c.name} c={c} onPropose={() => propose(c)} onDiscard={() => setRecos((x) => x.filter((y) => y.name !== c.name))} />
            ))}
          </div>
          {!recos.length && !gen && <div className="text-sm text-gray-500 bg-gray-50 rounded-xl px-4 py-3">No quedan recomendaciones por revisar.</div>}
        </div>
      )}

      {tab === "proposals" && (
        <div>
          <p className="text-sm text-gray-500 mb-4">
            Así lo ve el cliente en su portal: BullsEye le propone estas empresas con su fit y la razón, y él las aprueba para que las prospectemos o las rechaza. Al aprobarlas se cargan para prospectar y la IA busca sus contactos.
          </p>
          {!pending.length && <div className="text-sm text-gray-500 bg-gray-50 rounded-xl px-4 py-3">No hay empresas esperando la aprobación del cliente.</div>}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[...pending].sort((a, b) => b.fit - a.fit).map((c) => (
              <div key={c.name} className="bg-white rounded-2xl border border-gray-100 p-5 flex flex-col">
                <CardHead c={c} />
                <p className="text-[13px] text-gray-700 leading-relaxed mb-3">{c.reason}</p>
                <Facts c={c} />
                <div className="mt-auto flex gap-2">
                  <button onClick={() => decide(c, true)} disabled={busy === c.name}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-60" style={{ background: "#251762" }}>
                    {busy === c.name ? <IconLoader2 size={15} className="animate-spin" /> : <><IconCheck size={15} /> Aprobar</>}
                  </button>
                  <button onClick={() => decide(c, false)} disabled={busy === c.name}
                    className="flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-sm border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-60">
                    <IconX size={15} /> Rechazar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "approved" && (
        <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-100">
          {approved.map((c) => (
            <div key={c.name} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="font-medium text-sm" style={{ color: "#251762" }}>{c.name}</div>
                <div className="text-xs text-gray-500">{c.domain} · recomendada por IA · fit {c.fit}%</div>
              </div>
              <span className={`text-xs px-2 py-1 rounded-lg shrink-0 ${c.status === "Contactos encontrados" ? "bg-green-50 text-green-700" : c.status === "En prospección" ? "bg-indigo-50 text-indigo-700" : "bg-blue-50 text-blue-700"}`}>{c.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
