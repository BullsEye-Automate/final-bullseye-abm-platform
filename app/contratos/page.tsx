"use client";

// Sistema → Contratos (BETA, dic-2026, pedido de Ingri): contratos de los
// clientes en línea. Panel (indicadores, vencimientos, gráficos, upselling,
// facturación por moneda) y Listado (buscador, filtros y orden). Los campos
// calculados salen de lib/contratos/compute.ts con la fecha de hoy en Chile.
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { IconExternalLink, IconLoader2, IconPlus, IconRefresh, IconTable } from "@tabler/icons-react";
import { calcular, facturacionPorMoneda, hoyChile, indicadores, SEMAFORO_LABEL, UMBRALES, UPSELLING_ABIERTO, type Calculados } from "@/lib/contratos/compute";
import { fugaDe, type FugaCliente } from "@/lib/contratos/fuga";
import { ESTADOS, ETAPAS, fmtFecha, TIPOS_SERVICIO, type ContratoData } from "@/lib/contratos/schema";
import { Bars, Dias, Header, money, Pill, SemaforoTag, Tabs, Txt, type ContratoApi } from "./ui";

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

function Kpi({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="card p-4" style={{ borderTop: `4px solid ${color}` }}>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="text-3xl font-semibold text-[#140F3D] mt-1 tabular-nums">{value}</div>
    </div>
  );
}

const Th = ({ children, onClick, dir }: { children: React.ReactNode; onClick?: () => void; dir?: "asc" | "desc" | null }) => (
  <th className={`px-3 py-2 text-left font-medium whitespace-nowrap ${onClick ? "cursor-pointer select-none hover:text-brand" : ""}`} onClick={onClick}>
    {children}{dir ? (dir === "asc" ? " ▲" : " ▼") : ""}
  </th>
);
const enFuga = (r: Row) => !!r.fuga?.fuga && r.data.estado !== "Terminado";
const FugaTag = () => <span className="ml-2 px-2 py-0.5 rounded-full text-[11px] bg-[#E0457B]/15 text-[#B5265A] whitespace-nowrap" title="Tablero de Operaciones: los dos meses cerrados anteriores bajo el 80% de la meta de reuniones">Riesgo de fuga</span>;
const name = (r: Row) => <><Link href={`/contratos/${encodeURIComponent(r.id)}`} className="font-medium text-brand hover:underline">{s(r.data.cliente) || "Sin dato"}</Link>{enFuga(r) && <FugaTag />}</>;
const pctTxt = (n: number | null | undefined) => (n == null ? "Sin dato" : `${Math.round(n * 100)}%`);

function FugaSection({ rows, fuga }: { rows: Row[]; fuga: { allowed: boolean; clientes: FugaCliente[]; error?: string } | null }) {
  if (!fuga?.allowed) return null;
  const list = rows.filter(enFuga);
  return (
    <section className="card p-4">
      <h2 className="font-semibold text-[#140F3D]">En riesgo de fuga</h2>
      <p className="text-xs text-ink-muted mb-2">Contratos no terminados de clientes con la alerta de fuga del Tablero de Operaciones: los dos meses cerrados anteriores bajo el 80% de la meta de reuniones.</p>
      {!fuga.clientes.length && !fuga.error ? <p className="text-sm text-ink-muted flex items-center gap-2"><IconLoader2 size={14} className="animate-spin" /> Leyendo el Tablero de Operaciones…</p>
        : fuga.error && !fuga.clientes.length ? <p className="text-sm text-danger-fg">{fuga.error}</p>
        : !list.length ? <p className="text-sm text-ink-muted">Ningún cliente con contrato vigente tiene la alerta de fuga.</p>
        : <table className="w-full text-sm"><thead className="text-ink-muted bg-canvas"><tr>
            <th className="text-left px-3 py-2">Cliente</th><th className="text-left px-3 py-2">Estado del contrato</th><th className="text-left px-3 py-2">Cumplimiento mes anterior</th><th className="text-left px-3 py-2">Proyección del mes</th><th className="text-left px-3 py-2">Término</th>
          </tr></thead><tbody>{list.map((r) => <tr key={r.id} className="border-t">
            <td className="px-3 py-2">{name(r)}</td><td className="px-3 py-2"><Pill v={r.data.estado} /></td>
            <td className="px-3 py-2">{pctTxt(r.fuga?.cumplAnterior)}</td><td className="px-3 py-2">{pctTxt(r.fuga?.pctProy)}</td>
            <td className="px-3 py-2">{fmtFecha(r.calc.fechaTermino)}</td></tr>)}</tbody></table>}
    </section>
  );
}

function Panel({ rows, fuga }: { rows: Row[]; fuga: { allowed: boolean; clientes: FugaCliente[]; error?: string } | null }) {
  const k = indicadores(rows);
  const venc = rows.filter((r) => r.data.estado !== "Terminado" && r.calc.fechaTermino).sort((a, b) => (a.calc.diasParaVencer ?? 0) - (b.calc.diasParaVencer ?? 0));
  const porEstado = (["Activo", "Por renovar", "En negociación", "Pausado", "Terminado"] as string[])
    .map((e) => [e, rows.filter((r) => r.data.estado === e).length] as [string, number]);
  const sinEstado = rows.filter((r) => !r.data.estado).length;
  if (sinEstado) porEstado.push(["Sin estado", sinEstado]);
  const vigentes = rows.filter((r) => r.data.estado !== "Terminado");
  const tipos = new Map<string, number>();
  for (const r of vigentes) { const t = s(r.data.tipoServicio) || "Sin dato"; tipos.set(t, (tipos.get(t) ?? 0) + 1); }
  const ord = ["En propuesta", "Identificado", "Por explorar", "Ganado", "Perdido", "No aplica"];
  const ups = rows.filter((r) => r.data.upsellingEstado || r.data.upsellingDetalle)
    .sort((a, b) => ord.indexOf(s(a.data.upsellingEstado)) - ord.indexOf(s(b.data.upsellingEstado)));
  const fact = facturacionPorMoneda(rows);
  const conValor = vigentes.filter((r) => typeof r.data.valorMensual === "number").length;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
        <Kpi label="Activos" value={k.activos} color="#62E0D8" />
        <Kpi label="Por renovar" value={k.porRenovar} color="#F4B860" />
        <Kpi label="En negociación" value={k.enNegociacion} color="#9B4FC0" />
        <Kpi label={`Vencen en ${UMBRALES.venceAmarillo} días o menos`} value={k.vencen60} color="#E0457B" />
        <Kpi label="Renovaciones en rojo o amarillo" value={k.renovRojoAmarillo} color="#E0457B" />
        <Kpi label="Alertas de respaldo" value={k.alertasRespaldo} color="#F4B860" />
        <Kpi label="Upselling abierto" value={k.upsellingAbierto} color="#9B4FC0" />
        <Kpi label="Etapa por confirmar" value={k.etapaPorConfirmar} color="#140F3D" />
      </div>
      <FugaSection rows={rows} fuga={fuga} />

      <section className="card p-4">
        <h2 className="font-semibold text-[#140F3D]">Próximos vencimientos</h2>
        <p className="text-xs text-ink-muted mb-2">Contratos no terminados con fecha de término. Días en rojo si faltan {UMBRALES.venceRojo} o menos y en amarillo si faltan {UMBRALES.venceAmarillo} o menos. El semáforo mide los días hasta la fecha límite para avisar: verde más de {UMBRALES.amarilloAviso}, amarillo de {UMBRALES.rojoAviso + 1} a {UMBRALES.amarilloAviso}, rojo {UMBRALES.rojoAviso} o menos.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-ink-muted bg-canvas"><tr><Th>Cliente</Th><Th>Estado</Th><Th>Término</Th><Th>Días</Th><Th>Límite para avisar</Th><Th>Semáforo</Th><Th>Alerta de respaldo</Th><Th>Responsable</Th></tr></thead>
            <tbody>
              {venc.length ? venc.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="px-3 py-2">{name(r)}</td>
                  <td className="px-3 py-2"><Pill v={r.data.estado} /></td>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtFecha(r.calc.fechaTermino)}</td>
                  <td className="px-3 py-2"><Dias d={r.calc.diasParaVencer} /></td>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtFecha(r.calc.fechaLimiteAviso)}</td>
                  <td className="px-3 py-2"><SemaforoTag s={r.calc.semaforo} /></td>
                  <td className="px-3 py-2 text-[#B5265A]">{r.calc.alertaRespaldo ?? ""}</td>
                  <td className="px-3 py-2"><Txt v={r.data.responsable} /></td>
                </tr>
              )) : <tr><td colSpan={8} className="px-3 py-4 text-ink-muted">No hay contratos vigentes con fecha de término.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card p-4"><h2 className="font-semibold text-[#140F3D] mb-3">Contratos por estado</h2><Bars rows={porEstado.filter((x) => x[1] > 0)} /></section>
        <section className="card p-4"><h2 className="font-semibold text-[#140F3D] mb-1">Contratos vigentes por tipo de servicio</h2><p className="text-xs text-ink-muted mb-3">Todos menos los terminados</p><Bars rows={[...tipos].sort((a, b) => b[1] - a[1])} /></section>
      </div>

      <section className="card p-4">
        <h2 className="font-semibold text-[#140F3D]">Facturación mensual por moneda</h2>
        <p className="text-xs text-ink-muted mb-2">Contratos vigentes (activos, por renovar y en negociación). Solo cuenta los {conValor} de {vigentes.length} con valor mensual cargado; las monedas no se suman entre sí.</p>
        {fact.length ? (
          <div className="flex flex-wrap gap-3">
            {fact.map((f) => (
              <div key={f.moneda} className="rounded-card border px-4 py-3">
                <div className="text-xs text-ink-muted">{f.moneda} · {f.contratos} contrato{f.contratos === 1 ? "" : "s"}</div>
                <div className="text-xl font-semibold tabular-nums">{money(f.total, f.moneda)}</div>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-ink-muted">Ningún contrato vigente tiene valor mensual cargado.</p>}
      </section>

      <section className="card p-4">
        <h2 className="font-semibold text-[#140F3D]">Upselling</h2>
        <p className="text-xs text-ink-muted mb-2">Contratos con una oportunidad registrada. Abiertos = {UPSELLING_ABIERTO.join(" o ")}.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-ink-muted bg-canvas"><tr><Th>Cliente</Th><Th>Estado</Th><Th>Oportunidad</Th><Th>Valor mensual</Th></tr></thead>
            <tbody>
              {ups.length ? ups.map((r) => (
                <tr key={r.id} className="border-t align-top">
                  <td className="px-3 py-2">{name(r)}</td>
                  <td className="px-3 py-2"><Txt v={r.data.upsellingEstado} /></td>
                  <td className="px-3 py-2"><Txt v={r.data.upsellingDetalle} /></td>
                  <td className="px-3 py-2 whitespace-nowrap">{money(r.data.upsellingValorMensual, r.data.moneda)}</td>
                </tr>
              )) : <tr><td colSpan={4} className="px-3 py-4 text-ink-muted">Ningún contrato tiene upselling registrado.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

type Col = { key: string; label: string; get: (r: Row) => string | number | null; render: (r: Row) => React.ReactNode };
const COLS: Col[] = [
  { key: "cliente", label: "Cliente", get: (r) => s(r.data.cliente), render: name },
  { key: "tipoServicio", label: "Tipo de servicio", get: (r) => s(r.data.tipoServicio), render: (r) => <Txt v={r.data.tipoServicio} /> },
  { key: "estado", label: "Estado", get: (r) => s(r.data.estado), render: (r) => <Pill v={r.data.estado} /> },
  { key: "etapa", label: "Etapa", get: (r) => s(r.data.etapa), render: (r) => <Txt v={r.data.etapa} /> },
  { key: "fechaInicio", label: "Inicio", get: (r) => s(r.data.fechaInicio), render: (r) => fmtFecha(r.data.fechaInicio) },
  { key: "fechaTermino", label: "Término", get: (r) => r.calc.fechaTermino, render: (r) => fmtFecha(r.calc.fechaTermino) },
  { key: "dias", label: "Días para vencer", get: (r) => r.calc.diasParaVencer, render: (r) => <Dias d={r.calc.diasParaVencer} /> },
  { key: "limite", label: "Límite para avisar", get: (r) => r.calc.fechaLimiteAviso, render: (r) => fmtFecha(r.calc.fechaLimiteAviso) },
  { key: "semaforo", label: "Semáforo", get: (r) => r.calc.semaforo, render: (r) => <SemaforoTag s={r.calc.semaforo} /> },
  { key: "alerta", label: "Alerta de respaldo", get: (r) => r.calc.alertaRespaldo, render: (r) => <span className="text-[#B5265A]">{r.calc.alertaRespaldo ?? ""}</span> },
  { key: "valor", label: "Valor mensual", get: (r) => (typeof r.data.valorMensual === "number" ? r.data.valorMensual : null), render: (r) => money(r.data.valorMensual, r.data.moneda) },
  { key: "responsable", label: "Responsable", get: (r) => s(r.data.responsable), render: (r) => <Txt v={r.data.responsable} /> },
];

function Listado({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState({ estado: "", tipo: "", etapa: "", semaforo: "", responsable: "" });
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "cliente", dir: "asc" });
  const responsables = useMemo(() => [...new Set(rows.map((r) => s(r.data.responsable)).filter(Boolean))].sort(), [rows]);
  const list = useMemo(() => {
    const nq = norm(q.trim());
    const out = rows.filter((r) =>
      (!nq || norm(s(r.data.cliente)).includes(nq) || norm(s(r.data.razonSocial)).includes(nq))
      && (!f.estado || (f.estado === "__none" ? !r.data.estado : r.data.estado === f.estado))
      && (!f.tipo || (f.tipo === "__none" ? !r.data.tipoServicio : r.data.tipoServicio === f.tipo))
      && (!f.etapa || (f.etapa === "__none" ? !r.data.etapa : r.data.etapa === f.etapa))
      && (!f.semaforo || r.calc.semaforo === f.semaforo)
      && (!f.responsable || (f.responsable === "__none" ? !r.data.responsable : r.data.responsable === f.responsable)));
    const col = COLS.find((c) => c.key === sort.key) ?? COLS[0];
    const sg = sort.dir === "asc" ? 1 : -1;
    return out.sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      const ex = x == null || x === "", ey = y == null || y === "";
      if (ex || ey) return ex === ey ? 0 : ex ? 1 : -1; // vacíos siempre al final
      return sg * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "es"));
    });
  }, [rows, q, f, sort]);
  const sel = (key: keyof typeof f, label: string, opts: readonly string[] | [string, string][], none = true) => (
    <label className="flex flex-col gap-1 text-xs text-ink-muted">{label}
      <select className="input" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}>
        <option value="">Todos</option>
        {opts.map((o) => Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o}>{o}</option>)}
        {none && <option value="__none">Sin dato</option>}
      </select>
    </label>
  );
  return (
    <section className="card p-4 space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-ink-muted grow sm:grow-0">Buscar cliente
          <input className="input sm:w-56" type="search" placeholder="Cliente o razón social…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {sel("estado", "Estado", ESTADOS)}
        {sel("tipo", "Tipo de servicio", TIPOS_SERVICIO)}
        {sel("etapa", "Etapa", ETAPAS)}
        {sel("semaforo", "Semáforo", Object.entries(SEMAFORO_LABEL) as [string, string][], false)}
        {sel("responsable", "Responsable", responsables)}
        <span className="text-xs text-ink-muted pb-2">{list.length} de {rows.length}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-ink-muted bg-canvas"><tr>
            {COLS.map((c) => <Th key={c.key} dir={sort.key === c.key ? sort.dir : null}
              onClick={() => setSort((p) => ({ key: c.key, dir: p.key === c.key && p.dir === "asc" ? "desc" : "asc" }))}>{c.label}</Th>)}
          </tr></thead>
          <tbody>
            {list.map((r) => <tr key={r.id} className="border-t">{COLS.map((c) => <td key={c.key} className="px-3 py-2 whitespace-nowrap">{c.render(r)}</td>)}</tr>)}
            {!list.length && <tr><td colSpan={COLS.length} className="px-3 py-4 text-ink-muted">Ningún contrato calza con los filtros.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ContratosPage() {
  const vista = useSearchParams().get("vista") === "listado" ? "listado" : "panel";
  const { rows, canEdit, error, planilla, planillaUrl, fuga, reload } = useContratos();
  return (
    <div className="space-y-4">
      <Header title="Contratos" subtitle={<>Contratos de los clientes: fechas, renovaciones, condiciones y upselling. Fechas calculadas con el día de hoy en Chile ({fmtFecha(hoyChile())}).</>}>
        {canEdit && <Link href="/contratos/nuevo" className="btn btn-primary inline-flex items-center gap-1"><IconPlus size={16} /> Nuevo contrato</Link>}
      </Header>
      <Tabs active={vista} />
      <PlanillaBar planilla={planilla} url={planillaUrl} onSynced={reload} />
      {error ? <div className="card p-4 text-sm text-danger-fg">{error}</div>
        : !rows ? <div className="flex items-center gap-2 text-ink-muted"><IconLoader2 className="animate-spin" size={18} /> Cargando contratos…</div>
        : !rows.length ? <div className="card p-4 text-sm text-ink-muted">Aún no hay contratos cargados.</div>
        : vista === "listado" ? <Listado rows={rows} /> : <Panel rows={rows} fuga={fuga} />}
      {rows && <p className="text-xs text-ink-subtle">Módulo en beta. {canEdit ? "Puedes crear y editar contratos." : "Solo lectura: editan administración y gestión."}</p>}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><ContratosPage /></Suspense>;
}
