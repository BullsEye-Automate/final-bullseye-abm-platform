"use client";

// Sistema → Contratos (BETA, dic-2026, pedido de Ingri): una sola página con
// el diseño de su propuesta «Contratos de clientes · BullsEye» (indicadores,
// próximos vencimientos, clientes por estado y por tipo, upselling y todos los
// clientes con su detalle al tocarlos). Los campos calculados salen de
// lib/contratos/compute.ts con la fecha de hoy en Chile.
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { IconBell, IconExternalLink, IconLoader2, IconPlus, IconRefresh, IconTable } from "@tabler/icons-react";
import { calcular, facturacionPorMoneda, hoyChile, indicadores, UMBRALES, type Calculados, type Semaforo } from "@/lib/contratos/compute";
import { fugaDe, type FugaCliente } from "@/lib/contratos/fuga";
import { ESTADOS, fmtFecha, TIPOS_SERVICIO, type ContratoData } from "@/lib/contratos/schema";
import { BetaBadge, type ContratoApi } from "./ui";
import { CONTRATOS_CSS } from "./styles";

type Row = { id: string; data: ContratoData; calc: Calculados; fuga?: FugaCliente | null };
const s = (v: unknown) => (typeof v === "string" ? v : "");
const norm = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

type FilaError = { fila: number; id: string | null; cliente: string | null; mensajes: string[] };
type Planilla = { at: string; ok: boolean; error?: string; filas: number; creados: number; actualizados: number; errores: FilaError[]; soloEnPortal: { id: string; cliente: string | null }[] };

function useContratos() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planilla, setPlanilla] = useState<Planilla | null>(null);
  const [planillaUrl, setPlanillaUrl] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [fuga, setFuga] = useState<{ allowed: boolean; clientes: FugaCliente[]; error?: string } | null>(null);
  // Alerta de fuga del Tablero de Operaciones: aparte, para no frenar la carga
  useEffect(() => {
    fetch("/api/contratos/fuga").then((r) => r.json()).then((j) => setFuga({ allowed: !!j.allowed, clientes: j.clientes ?? [], error: j.error }))
      .catch(() => setFuga({ allowed: true, clientes: [], error: "No se pudo leer el Tablero de Operaciones" }));
  }, []);
  useEffect(() => {
    fetch("/api/contratos").then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 404) throw new Error("El módulo Contratos no está disponible.");
      if (!r.ok) throw new Error(j.error ?? "No se pudieron leer los contratos");
      const hoy = hoyChile();
      setRows((j.contratos as ContratoApi[]).map((c) => ({ id: c.id, data: c.data, calc: calcular(c.data, hoy) })));
      setCanEdit(!!j.canEdit);
      setPlanilla(j.planilla ?? null); setPlanillaUrl(j.planillaUrl ?? null);
    }).catch((e) => setError(e.message));
  }, [tick]);
  const withFuga = useMemo(() => rows && fuga?.allowed && fuga.clientes.length
    ? rows.map((r) => ({ ...r, fuga: fugaDe(r.data, fuga.clientes) })) : rows, [rows, fuga]);
  return { rows: withFuga, canEdit, error, planilla, planillaUrl, fuga, reload: () => setTick((t) => t + 1) };
}

const hace = (iso: string) => {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return min < 1 ? "recién" : min < 60 ? `hace ${min} min` : `el ${new Date(iso).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" })}`;
};

// Franja de la planilla de Google que alimenta el módulo (lib/contratos/sheet.ts)
function PlanillaBar({ planilla, url, onSynced }: { planilla: Planilla | null; url: string | null; onSynced: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!url) return null;
  const sync = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/contratos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "sincronizar" }) });
      const j = await r.json().catch(() => ({}));
      const p = j.planilla as Planilla | undefined;
      setMsg(p?.ok ? `Listo: ${p.creados} nuevos y ${p.actualizados} actualizados.` : p?.error ?? j.error ?? "No se pudo leer la planilla");
      onSynced();
    } finally { setBusy(false); }
  };
  const errs = planilla?.errores ?? [], solo = planilla?.soloEnPortal ?? [];
  return (
    <div className="card p-3 text-sm space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="inline-flex items-center gap-1 text-ink-muted"><IconTable size={16} /> La planilla <b className="text-ink">Contratos BullsEye (portal)</b> manda; lo que se edita aquí también se guarda allá.</span>
        {planilla && <span className={planilla.ok ? "text-ink-muted" : "text-danger-fg"}>{planilla.ok ? `Leída ${hace(planilla.at)} · ${planilla.filas} filas` : `No se pudo leer ${hace(planilla.at)}: ${planilla.error}`}</span>}
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline"><IconExternalLink size={14} /> Abrir planilla</a>
        <button type="button" className="btn btn-secondary inline-flex items-center gap-1 !py-1" disabled={busy} onClick={sync}>
          {busy ? <IconLoader2 size={14} className="animate-spin" /> : <IconRefresh size={14} />} Sincronizar ahora
        </button>
        {msg && <span className="text-ink-muted">{msg}</span>}
      </div>
      {errs.length > 0 && (
        <details className="rounded-md bg-[#E0457B]/10 px-3 py-2">
          <summary className="cursor-pointer text-[#B5265A]">{errs.length} fila{errs.length === 1 ? "" : "s"} de la planilla con errores: no se copiaron (el portal muestra su versión anterior)</summary>
          <ul className="mt-2 space-y-1 text-xs">
            {errs.map((e) => <li key={e.fila}><b>Fila {e.fila}</b>{e.cliente ? ` (${e.cliente})` : ""}: {e.mensajes.join(" · ")}</li>)}
          </ul>
        </details>
      )}
      {solo.length > 0 && (
        <details className="rounded-md bg-[#F5B83D]/15 px-3 py-2">
          <summary className="cursor-pointer text-[#8A5A00]">{solo.length} contrato{solo.length === 1 ? "" : "s"} del portal ya no está{solo.length === 1 ? "" : "n"} en la planilla (no se borraron)</summary>
          <ul className="mt-2 space-y-1 text-xs">{solo.map((c) => <li key={c.id}><Link className="text-brand hover:underline" href={`/contratos/${encodeURIComponent(c.id)}`}>{c.id}</Link>{c.cliente ? ` · ${c.cliente}` : ""}</li>)}</ul>
        </details>
      )}
    </div>
  );
}


const enFuga = (r: Row) => !!r.fuga?.fuga && r.data.estado !== "Terminado";
const pill = (v: unknown) => { const t = s(v); return <span className={`pill${t ? " p-" + t.replace(/ /g, "-") : ""}`}>{t || "—"}</span>; };
const fnum = (n: unknown) => (typeof n === "number" ? n.toLocaleString("es-CL") : "");
const SEM_CORTO: Record<Exclude<Semaforo, null>, string> = { ROJO: "ROJO: decidir ya", AMARILLO: "AMARILLO: negociar", VERDE: "VERDE: al día", SIN_FECHAS: "Sin fechas" };
const semCls = (x: Semaforo) => (x === "ROJO" ? "bad" : x === "AMARILLO" ? "warn" : x === "VERDE" ? "ok" : "");
const pctTxt = (n: number | null | undefined) => (n == null ? "—" : `${Math.round(n * 100)}%`);

function Barras({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return <>{rows.map(([l, v]) => (
    <div key={l} className="bar"><div className="l">{l}</div>
      <div className="t" title={`${l}: ${v} clientes`}><div className="f" style={{ width: `${(v / max) * 100}%` }} /></div>
      <div className="v">{v}</div></div>
  ))}</>;
}

// Campos del detalle al tocar un cliente (los vacíos no se muestran, como en la propuesta)
const DETALLE: [keyof ContratoData | "_termino" | "_limite" | "_alerta" | "_valor", string, "fecha"?][] = [
  ["etapa", "Etapa"], ["tipoContrato", "Tipo de contrato"], ["numeroRenovacion", "N° renovación"], ["razonSocial", "Razón social"],
  ["referenciaPropuesta", "Referencia propuesta"], ["cerroVendedor", "Cerró (vendedor)"], ["kam", "KAM de la cuenta"],
  ["propuestaEnviada", "Propuesta enviada", "fecha"], ["propuestaAceptada", "Propuesta aceptada", "fecha"], ["medioAceptacion", "Medio de aceptación"],
  ["contratoFirmado", "Contrato firmado", "fecha"], ["inicioImplementacion", "Inicio implementación", "fecha"], ["_alerta", "Alerta de respaldo"],
  ["fechaInicio", "Fecha inicio", "fecha"], ["duracionMeses", "Duración (meses)"], ["_termino", "Fecha término"], ["renovacionAutomatica", "Renovación automática"],
  ["diasAviso", "Aviso no renovación (días)"], ["_limite", "Fecha límite aviso"], ["_valor", "Valor mensual"], ["condicionesPago", "Condiciones de pago"],
  ["clausulas", "Condiciones / cláusulas especiales"], ["contactoCliente", "Contacto cliente"], ["notas", "Notas"],
];
function detalleValor(r: Row, k: (typeof DETALLE)[number][0], f?: "fecha"): string {
  if (k === "_termino") return fmtFecha(r.calc.fechaTermino);
  if (k === "_limite") return fmtFecha(r.calc.fechaLimiteAviso);
  if (k === "_alerta") return r.calc.alertaRespaldo ?? "";
  if (k === "_valor") return typeof r.data.valorMensual === "number" ? `${fnum(r.data.valorMensual)} ${s(r.data.moneda)}`.trim() : "";
  const v = r.data[k];
  if (v == null || v === "") return "";
  return f ? fmtFecha(String(v)) : String(v);
}

function TodosLosClientes({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState(""), [fe, setFe] = useState(""), [ft, setFt] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const list = useMemo(() => {
    const nq = norm(q.trim());
    return rows.filter((r) => (!nq || norm(s(r.data.cliente)).includes(nq)) && (!fe || r.data.estado === fe) && (!ft || r.data.tipoServicio === ft));
  }, [rows, q, fe, ft]);
  const toggle = (id: string) => setOpen((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <section className="ccard">
      <h2>Todos los clientes</h2>
      <p className="sub">Toca un cliente para ver condiciones, contacto y notas</p>
      <div className="tools">
        <input type="search" placeholder="Buscar cliente…" aria-label="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Filtrar por estado" value={fe} onChange={(e) => setFe(e.target.value)}><option value="">Todos los estados</option>{ESTADOS.map((x) => <option key={x}>{x}</option>)}</select>
        <select aria-label="Filtrar por tipo" value={ft} onChange={(e) => setFt(e.target.value)}><option value="">Todos los tipos</option>{TIPOS_SERVICIO.map((x) => <option key={x}>{x}</option>)}</select>
      </div>
      <div className="tw"><table>
        <thead><tr><th>Cliente</th><th>Tipo</th><th>Estado</th><th>Servicios</th><th>Responsable</th></tr></thead>
        <tbody>
          {!list.length && <tr><td colSpan={5} className="empty">No hay clientes con esos filtros.</td></tr>}
          {list.map((r) => {
            const items = DETALLE.map(([k, label, f]) => [label, detalleValor(r, k, f)] as const).filter(([, v]) => v);
            const link = s(r.data.linkContrato);
            return [
              <tr key={r.id} className="row" tabIndex={0} onClick={() => toggle(r.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(r.id); } }}>
                <td>{s(r.data.cliente) || "—"}{enFuga(r) && <span className="pill p-fuga" title="Tablero de Operaciones: los dos meses cerrados anteriores bajo el 80% de la meta de reuniones">Riesgo de fuga</span>}</td>
                <td className="nw">{s(r.data.tipoServicio) || "—"}</td><td>{pill(r.data.estado)}</td>
                <td>{s(r.data.servicios)}</td><td>{s(r.data.responsable)}</td>
              </tr>,
              open.has(r.id) && <tr key={r.id + ":d"} className="det"><td colSpan={5}><div className="dl">
                {items.map(([l, v]) => <div key={l}><span>{l}</span>{v}</div>)}
                {/^https?:\/\//.test(link) && <div><span>Contrato</span><a className="lk" href={link} target="_blank" rel="noopener noreferrer">Abrir contrato</a></div>}
                <div><span>Ficha</span><Link className="lk" href={`/contratos/${encodeURIComponent(r.id)}`}>Ver ficha, editar e historial</Link></div>
                {!items.length && !link && <div className="empty">Sin más datos registrados.</div>}
              </div></td></tr>,
            ];
          })}
        </tbody>
      </table></div>
    </section>
  );
}

// Indicadores de arriba: al tocarlos se despliega la lista de esos contratos
type Kpi = { key: string; label: string; color: string; f: (r: Row) => boolean; extra: [string, (r: Row) => React.ReactNode] };
const vigente = (r: Row) => r.data.estado !== "Terminado";
const KPIS: Kpi[] = [
  { key: "activos", label: "Contratos activos", color: "#62E0D8", f: (r) => r.data.estado === "Activo", extra: ["Servicios", (r) => s(r.data.servicios)] },
  { key: "renovar", label: "Por renovar", color: "#F4B860", f: (r) => r.data.estado === "Por renovar", extra: ["Etapa", (r) => s(r.data.etapa)] },
  { key: "vencen", label: `Vencen en ${UMBRALES.venceAmarillo} días o menos`, color: "#E0457B", f: (r) => vigente(r) && r.calc.diasParaVencer != null && r.calc.diasParaVencer <= UMBRALES.venceAmarillo, extra: ["Renovación automática", (r) => s(r.data.renovacionAutomatica)] },
  { key: "upselling", label: "Upselling abierto", color: "#9B4FC0", f: (r) => ["Identificado", "En propuesta"].includes(s(r.data.upsellingEstado)), extra: ["Oportunidad", (r) => `${s(r.data.upsellingEstado)}${s(r.data.upsellingDetalle) ? ": " + s(r.data.upsellingDetalle) : ""}`] },
  { key: "semaforo", label: "Renovaciones en rojo o amarillo", color: "#E0457B", f: (r) => r.calc.semaforo === "ROJO" || r.calc.semaforo === "AMARILLO", extra: ["Límite para avisar", (r) => fmtFecha(r.calc.fechaLimiteAviso)] },
  { key: "respaldo", label: "Alertas de respaldo", color: "#F4B860", f: (r) => !!r.calc.alertaRespaldo, extra: ["Alerta", (r) => <span className="bad">{r.calc.alertaRespaldo}</span>] },
];

function KpiLista({ k, rows, onClose }: { k: Kpi; rows: Row[]; onClose: () => void }) {
  const list = [...rows].sort((a, b) => (a.calc.diasParaVencer ?? 1e9) - (b.calc.diasParaVencer ?? 1e9) || s(a.data.cliente).localeCompare(s(b.data.cliente), "es"));
  return (
    <section className="ccard klist">
      <div className="khead"><h2>{k.label} · {rows.length}</h2><button type="button" className="kclose" onClick={onClose}>Cerrar ✕</button></div>
      <div className="tw"><table>
        <thead><tr><th>Cliente</th><th>Estado</th><th>Fecha término</th><th>Días</th><th>Semáforo</th><th>{k.extra[0]}</th><th>Responsable</th></tr></thead>
        <tbody>
          {!list.length && <tr><td colSpan={7} className="empty">No hay contratos en este grupo.</td></tr>}
          {list.map((r) => { const d = r.calc.diasParaVencer; return (
            <tr key={r.id}>
              <td><Link className="lk" href={`/contratos/${encodeURIComponent(r.id)}`}>{s(r.data.cliente) || r.id}</Link>{enFuga(r) && <span className="pill p-fuga">Riesgo de fuga</span>}</td>
              <td>{pill(r.data.estado)}</td><td className="nw">{fmtFecha(r.calc.fechaTermino) || "—"}</td>
              <td className={`n${d != null && d <= UMBRALES.venceRojo ? " bad" : d != null && d <= UMBRALES.venceAmarillo ? " warn" : ""}`}>{d == null ? "—" : fnum(d)}</td>
              <td className={`nw ${semCls(r.calc.semaforo)}`}>{r.calc.semaforo ? SEM_CORTO[r.calc.semaforo] : ""}</td>
              <td>{k.extra[1](r)}</td><td>{s(r.data.responsable) || s(r.data.kam)}</td>
            </tr>); })}
        </tbody>
      </table></div>
    </section>
  );
}

function Vista({ rows, fuga }: { rows: Row[]; fuga: { allowed: boolean; clientes: FugaCliente[]; error?: string } | null }) {
  const [sel, setSel] = useState<string | null>(null);
  const selKpi = KPIS.find((x) => x.key === sel) ?? null;
  const venc = rows.filter((r) => r.data.estado !== "Terminado" && r.calc.fechaTermino).sort((a, b) => (a.calc.diasParaVencer ?? 0) - (b.calc.diasParaVencer ?? 0));
  const cuenta = (arr: Row[], get: (r: Row) => string) => { const m = new Map<string, number>(); for (const r of arr) m.set(get(r), (m.get(get(r)) ?? 0) + 1); return m; };
  const ce = cuenta(rows, (r) => s(r.data.estado) || "Sin estado");
  const porEstado = ["Activo", "Por renovar", "En negociación", "Pausado", "Terminado", "Sin estado"].filter((x) => ce.has(x)).map((x) => [x, ce.get(x)!] as [string, number]);
  const porTipo = [...cuenta(rows.filter((r) => r.data.estado !== "Terminado"), (r) => s(r.data.tipoServicio) || "Sin definir")].sort((a, b) => b[1] - a[1]);
  const ord = ["En propuesta", "Identificado", "Por explorar", "Ganado", "Perdido", "No aplica"];
  const ups = rows.filter((r) => r.data.upsellingEstado).sort((a, b) => ord.indexOf(s(a.data.upsellingEstado)) - ord.indexOf(s(b.data.upsellingEstado)));
  const fugas = fuga?.allowed ? rows.filter(enFuga) : [];
  const fact = facturacionPorMoneda(rows);
  return (
    <>
      <div className="kpis">
        {KPIS.map((x) => {
          const n = rows.filter(x.f).length, on = sel === x.key;
          return (
            <button key={x.key} type="button" className={`ccard kpi kbtn${on ? " on" : ""}`} style={{ borderTop: `4px solid ${x.color}` }}
              aria-expanded={on} onClick={() => setSel(on ? null : x.key)} title={on ? "Ocultar la lista" : "Ver cuáles son"}>
              <div className="label">{x.label}</div><div className="num">{n}</div>
              <div className="ver">{on ? "Ocultar ▲" : "Ver cuáles ▼"}</div>
            </button>
          );
        })}
      </div>
      {selKpi && <KpiLista k={selKpi} rows={rows.filter(selKpi.f)} onClose={() => setSel(null)} />}

      {fugas.length > 0 && (
        <section className="ccard">
          <h2>En riesgo de fuga</h2>
          <p className="sub">Clientes con contrato vigente y la alerta de fuga del Tablero de Operaciones: los dos meses cerrados anteriores bajo el 80% de la meta de reuniones.</p>
          <div className="tw"><table><thead><tr><th>Cliente</th><th>Estado</th><th>Cumplimiento mes anterior</th><th>Proyección del mes</th><th>Fecha término</th></tr></thead>
            <tbody>{fugas.map((r) => <tr key={r.id}><td>{s(r.data.cliente)}</td><td>{pill(r.data.estado)}</td><td className="n">{pctTxt(r.fuga?.cumplAnterior)}</td><td className="n">{pctTxt(r.fuga?.pctProy)}</td><td className="nw">{fmtFecha(r.calc.fechaTermino)}</td></tr>)}</tbody></table></div>
        </section>
      )}

      <section className="ccard">
        <h2>Próximos vencimientos</h2>
        <p className="sub">Contratos no terminados con fecha de término. Los días van en magenta si faltan {UMBRALES.venceRojo} o menos y en amarillo si faltan {UMBRALES.venceAmarillo} o menos. El semáforo mide los días hasta la fecha límite para avisar: verde más de {UMBRALES.amarilloAviso}, amarillo de {UMBRALES.rojoAviso + 1} a {UMBRALES.amarilloAviso}, rojo {UMBRALES.rojoAviso} o menos. Ambos se calculan con la fecha de hoy.</p>
        <div className="tw"><table>
          <thead><tr><th>Cliente</th><th>Estado</th><th>Fecha término</th><th>Días</th><th>Límite para avisar</th><th>Semáforo</th><th>Alerta de respaldo</th><th>Responsable</th></tr></thead>
          <tbody>
            {!venc.length && <tr><td colSpan={8} className="empty">No hay contratos vigentes con fecha de término.</td></tr>}
            {venc.map((r) => { const d = r.calc.diasParaVencer ?? 0; return (
              <tr key={r.id}>
                <td>{s(r.data.cliente)}</td><td>{pill(r.data.estado)}</td><td className="nw">{fmtFecha(r.calc.fechaTermino)}</td>
                <td className={`n${d <= UMBRALES.venceRojo ? " bad" : d <= UMBRALES.venceAmarillo ? " warn" : ""}`}>{fnum(r.calc.diasParaVencer)}</td>
                <td className="nw">{fmtFecha(r.calc.fechaLimiteAviso)}</td>
                <td className={`nw ${semCls(r.calc.semaforo)}`}>{r.calc.semaforo ? SEM_CORTO[r.calc.semaforo] : ""}</td>
                <td className={r.calc.alertaRespaldo ? "bad" : ""}>{r.calc.alertaRespaldo ?? ""}</td><td>{s(r.data.responsable)}</td>
              </tr>); })}
          </tbody>
        </table></div>
      </section>

      <div className="grid2">
        <div className="ccard"><h2>Clientes por estado</h2><p className="sub">Todos los clientes</p><Barras rows={porEstado} /></div>
        <div className="ccard"><h2>Clientes vigentes por tipo de servicio</h2><p className="sub">Todos menos los terminados</p><Barras rows={porTipo} /></div>
      </div>

      <section className="ccard">
        <h2>Upselling</h2>
        <p className="sub">Clientes con una oportunidad registrada</p>
        <div className="tw"><table>
          <thead><tr><th>Cliente</th><th>Estado</th><th>Oportunidad</th><th>Valor mensual</th></tr></thead>
          <tbody>
            {!ups.length && <tr><td colSpan={4} className="empty">Ningún cliente tiene upselling registrado.</td></tr>}
            {ups.map((r) => <tr key={r.id}><td>{s(r.data.cliente)}</td><td className="nw">{s(r.data.upsellingEstado)}</td><td>{s(r.data.upsellingDetalle)}</td>
              <td className="n">{typeof r.data.upsellingValorMensual === "number" ? `${fnum(r.data.upsellingValorMensual)} ${s(r.data.moneda)}`.trim() : ""}</td></tr>)}
          </tbody>
        </table></div>
      </section>

      <TodosLosClientes rows={rows} />

      {fact.length > 0 && (
        <section className="ccard">
          <h2>Facturación mensual por moneda</h2>
          <p className="sub">Contratos vigentes con valor mensual cargado; las monedas no se suman entre sí.</p>
          <div className="kpis" style={{ marginBottom: 0 }}>
            {fact.map((f) => <div key={f.moneda} className="ccard kpi"><div className="label">{f.moneda} · {f.contratos} contrato{f.contratos === 1 ? "" : "s"}</div><div className="num" style={{ fontSize: 26 }}>{fnum(f.total)}</div></div>)}
          </div>
        </section>
      )}
    </>
  );
}

function ContratosPage() {
  const { rows, canEdit, error, planilla, planillaUrl, fuga, reload } = useContratos();
  const k = rows ? indicadores(rows) : null;
  return (
    <div className="ct-root">
      <style>{CONTRATOS_CSS}</style>
      <div className="ct-wrap">
        <header>
          <div>
            <div className="brand">BullsEye · Contratos</div>
            <h1>Contratos de clientes<BetaBadge /></h1>
            {k && <p className="lead">Hay <b>{k.activos}</b> contratos activos y <b>{k.porRenovar}</b> por renovar. <b>{k.vencen60}</b>{k.vencen60 === 1 ? " vence" : " vencen"} en los próximos {UMBRALES.venceAmarillo} días.</p>}
          </div>
          <div className="actions">
            <span className="stamp">Datos al {fmtFecha(hoyChile())}</span>
            <Link href="/contratos/alertas" className="btn btn-secondary inline-flex items-center gap-1"><IconBell size={16} /> Alertas por correo</Link>
            {canEdit && <Link href="/contratos/nuevo" className="btn btn-primary inline-flex items-center gap-1"><IconPlus size={16} /> Nuevo contrato</Link>}
          </div>
        </header>
        {error ? <div className="ccard bad">{error}</div>
          : !rows ? <div className="flex items-center gap-2" style={{ color: "var(--tx2)" }}><IconLoader2 className="animate-spin" size={18} /> Cargando contratos…</div>
          : !rows.length ? <div className="ccard empty">Aún no hay contratos cargados.</div>
          : <Vista rows={rows} fuga={fuga} />}
        <PlanillaBar planilla={planilla} url={planillaUrl} onSynced={reload} />
        <footer>Fuente: planilla «Contratos BullsEye (portal)», fusión del control de contratos de Ingri y la planilla de seguimiento de Cote. Se lee en vivo cada vez que se abre esta página. Módulo en beta. {canEdit ? "Puedes crear y editar contratos." : "Solo lectura: editan administración y gestión."}</footer>
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><ContratosPage /></Suspense>;
}
