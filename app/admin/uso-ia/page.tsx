"use client";

import { useEffect, useRef, useState } from "react";
import CostosIa from "@/components/admin/CostosIa";
import { IconLoader2, IconRefresh, IconSparkles, IconAlertCircle, IconTrendingUp, IconCpu, IconDownload } from "@tabler/icons-react";

type FunctionRow = { calls: number; input_tokens: number; output_tokens: number; cost_usd: number };
type ClientRow   = { name: string; calls: number; cost_usd: number };
type UserRow     = { email: string; calls: number; cost_usd: number };
type ModelRow    = { calls: number; input_tokens: number; output_tokens: number; cost_usd: number };
type DayRow      = { calls: number; cost_usd: number };

type UsageData = {
  period_days: number;
  total_calls: number;
  total_cost_usd: number;
  total_input_tokens: number;
  total_output_tokens: number;
  by_function: Record<string, FunctionRow>;
  by_client: Record<string, ClientRow>;
  by_user: Record<string, UserRow>;
  by_model: Record<string, ModelRow>;
  by_day: Record<string, DayRow>;
  functions_by_day: Record<string, Record<string, { calls: number; cost_usd: number }>>;
  top_functions_by_cost: Array<[string, FunctionRow]>;
  top_functions_by_calls: Array<[string, FunctionRow]>;
};

const FUNCTION_LABELS: Record<string, string> = {
  campana_hibrida_senal:          "Campaña híbrida: señal por empresa",
  campana_hibrida_hipotesis:      "Campaña híbrida: hipótesis por contacto",
  message_generation_sequence:    "Generación de mensajes (secuencia)",
  message_generation_simple:      "Generación de mensajes (simple)",
  message_review_haiku:           "Revisión de mensajes (Haiku)",
  segment_routing:                "Clasificación de segmento",
  prefilter:                      "Pre-filtro de contactos",
  deep_research:                  "Investigación profunda",
  agente_contenido_chat:          "Chat agente SDR",
  agente_contenido_v2:            "Agente SDR (chat-v2)",
  company_research_fast:          "Investigación rápida de empresa",
  discovery_recommendation:       "Discovery de empresas",
  infer_company_name_from_bio:    "Inferir empresa desde bio (Lemlist)",
  sales_nav_recommendations:      "Recomendaciones Sales Navigator",
  training_parse_pdf:             "Parseo de PDF (entrenamiento)",
  hubspot_calls_analyze:          "Análisis de llamadas (HubSpot)",
  company_scrape_contacts:        "Extracción de contactos de empresa",
  company_diagnose:               "Diagnóstico de empresa",
  company_research_diagnostic:    "Investigación de empresa (diagnóstico)",
  company_research_one:           "Investigación de empresa (una)",
  client_generate_campaign_texts: "Generación de textos de campaña",
  client_generate_clay_config:    "Generación de config de Clay",
  client_clay_scoring_prompt:     "Generación de prompt de scoring (Clay)",
};

function fmt(n: number, decimals = 1) {
  return n.toFixed(decimals);
}

function fmtTokens(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

// Auto-refresh desactivado — el usuario puede refrescar manualmente con el botón
// const AUTO_REFRESH_MS = 5 * 60 * 1000;

type FunctionDetail = {
  function_name: string;
  period_days: number;
  total_calls: number;
  total_cost_usd: number;
  total_input_tokens: number;
  total_output_tokens: number;
  by_client: Record<string, { name: string; calls: number; cost_usd: number; input_tokens: number; output_tokens: number }>;
  by_day: Record<string, { calls: number; cost_usd: number }>;
  by_model: Record<string, { calls: number; cost_usd: number; input_tokens: number; output_tokens: number }>;
  by_user?: Record<string, { email: string; calls: number; cost_usd: number }>;
  metadata_stats: {
    total_contacts: number;
    total_companies: number;
    total_sequences: number;
    avg_tokens_per_contact: number;
    avg_cost_per_contact: number;
  };
};

function toDateStr(d: Date): string {
  return d.toISOString().split("T")[0];
}

function calculateDateRange(filter: string): { from: string; to: string } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = toDateStr(today);

  switch (filter) {
    case "hoy":
      return { from: todayStr, to: todayStr };
    case "ayer": {
      const ayer = new Date(today);
      ayer.setDate(today.getDate() - 1);
      const ayerStr = toDateStr(ayer);
      return { from: ayerStr, to: ayerStr };
    }
    case "esta-semana": {
      const start = new Date(today);
      // Lunes como inicio de semana
      const day = today.getDay() === 0 ? 6 : today.getDay() - 1;
      start.setDate(today.getDate() - day);
      return { from: toDateStr(start), to: todayStr };
    }
    case "semana-pasada": {
      const endLast = new Date(today);
      const day = today.getDay() === 0 ? 6 : today.getDay() - 1;
      endLast.setDate(today.getDate() - day - 1); // domingo de la semana pasada
      const startLast = new Date(endLast);
      startLast.setDate(endLast.getDate() - 6); // lunes de la semana pasada
      return { from: toDateStr(startLast), to: toDateStr(endLast) };
    }
    case "este-mes": {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      return { from: toDateStr(start), to: todayStr };
    }
    case "mes-pasado": {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const end   = new Date(today.getFullYear(), today.getMonth(), 0); // último día del mes anterior
      return { from: toDateStr(start), to: toDateStr(end) };
    }
    case "ultimos-30": {
      const start = new Date(today);
      start.setDate(today.getDate() - 29);
      return { from: toDateStr(start), to: todayStr };
    }
    default: {
      const start = new Date(today);
      start.setDate(today.getDate() - 6);
      return { from: toDateStr(start), to: todayStr };
    }
  }
}

export default function UsoIAPage() {
  const [filterType, setFilterType] = useState<string>("ultimos-30");
  const [customDates, setCustomDates] = useState<{ from: string; to: string } | null>(null);
  const [showCustom, setShowCustom] = useState(false);
  const [data, setData]     = useState<UsageData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]   = useState<string | null>(null);
  const [detailFn, setDetailFn] = useState<string | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exportSections, setExportSections] = useState({
    resumen: true, funciones: true, clientes: true, usuarios: true, modelos: true, dias: true,
  });
  const exportMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showExportMenu) return;
    function handleClick(e: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showExportMenu]);
  const [detailData, setDetailData] = useState<FunctionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Siempre usar from/to para rangos exactos (days era impreciso para "mes pasado", "semana pasada")
  const dateRange = customDates ?? calculateDateRange(filterType);

  function exportCSV() {
    if (!data) return;
    const rows: string[][] = [];
    const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;

    if (exportSections.resumen) {
      rows.push(["Informe de Uso de IA"]);
      rows.push(["Período", `${dateRange.from} → ${dateRange.to}`]);
      rows.push(["Costo total USD", fmt(data.total_cost_usd)]);
      rows.push(["Llamadas totales", String(data.total_calls)]);
      rows.push([]);
    }

    if (exportSections.funciones) {
      rows.push(["--- Por función ---"]);
      rows.push(["Función", "Llamadas", "Tokens input", "Tokens output", "Costo USD"]);
      Object.entries(data.by_function)
        .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
        .forEach(([fn, r]) =>
          rows.push([FUNCTION_LABELS[fn] ?? fn, String(r.calls), String(r.input_tokens), String(r.output_tokens), fmt(r.cost_usd)])
        );
      rows.push([]);
    }

    if (exportSections.clientes) {
      rows.push(["--- Por cliente ---"]);
      rows.push(["Cliente", "Llamadas", "Costo / llamada", "Costo USD", "% del total"]);
      Object.entries(data.by_client)
        .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
        .forEach(([, r]) => rows.push([
          r.name, String(r.calls),
          fmt(r.cost_usd / r.calls),
          fmt(r.cost_usd),
          fmt((r.cost_usd / data.total_cost_usd) * 100) + "%",
        ]));
      rows.push([]);
    }

    if (exportSections.usuarios && Object.keys(data.by_user ?? {}).length > 0) {
      rows.push(["--- Por usuario ---"]);
      rows.push(["Usuario", "Llamadas", "Costo USD"]);
      Object.entries(data.by_user ?? {})
        .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
        .forEach(([, r]) => rows.push([r.email, String(r.calls), fmt(r.cost_usd)]));
      rows.push([]);
    }

    if (exportSections.modelos) {
      rows.push(["--- Por modelo ---"]);
      rows.push(["Modelo", "Llamadas", "Tokens input", "Tokens output", "Costo USD"]);
      Object.entries(data.by_model)
        .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
        .forEach(([model, r]) =>
          rows.push([model, String(r.calls), String(r.input_tokens), String(r.output_tokens), fmt(r.cost_usd)])
        );
      rows.push([]);
    }

    if (exportSections.dias) {
      rows.push(["--- Por día ---"]);
      rows.push(["Día", "Llamadas", "Costo USD"]);
      Object.entries(data.by_day ?? {})
        .sort((a, b) => a[0].localeCompare(b[0]))
        .forEach(([day, r]) => rows.push([day, String(r.calls), fmt(r.cost_usd)]));
    }

    const csv = rows.map((row) => row.map(q).join(",")).join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `uso-ia_${dateRange.from}_${dateRange.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setShowExportMenu(false);
  }

  function exportDetailCSV() {
    if (!detailData || !detailFn) return;
    const rows: string[][] = [];
    const q = (s: string | number) => `"${String(s).replace(/"/g, '""')}"`;
    const fnLabel = detailFn === "agente_contenido_v2,agente_contenido_chat"
      ? "Agente SDR (chat + chat-v2 combinados)"
      : (FUNCTION_LABELS[detailFn] ?? detailFn);

    rows.push([fnLabel]);
    rows.push(["Período", `${dateRange.from} → ${dateRange.to}`]);
    rows.push(["Llamadas totales", String(detailData.total_calls)]);
    rows.push(["Costo total USD", fmt(detailData.total_cost_usd)]);
    rows.push(["Costo / llamada", fmt(detailData.total_cost_usd / detailData.total_calls)]);
    rows.push([]);

    if (Object.keys(detailData.by_client).length > 0) {
      rows.push(["--- Consumo por cliente ---"]);
      rows.push(["Cliente", "Llamadas", "Costo USD"]);
      Object.entries(detailData.by_client)
        .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
        .forEach(([, r]) => rows.push([r.name, String(r.calls), fmt(r.cost_usd)]));
      rows.push([]);
    }

    if (detailData.by_user && Object.keys(detailData.by_user).length > 0) {
      rows.push(["--- Por usuario ---"]);
      rows.push(["Usuario", "Llamadas", "Costo USD"]);
      Object.entries(detailData.by_user)
        .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
        .forEach(([, r]) => rows.push([r.email, String(r.calls), fmt(r.cost_usd)]));
      rows.push([]);
    }

    if (Object.keys(detailData.by_model).length > 0) {
      rows.push(["--- Por modelo ---"]);
      rows.push(["Modelo", "Llamadas", "Tokens input", "Tokens output", "Costo USD"]);
      Object.entries(detailData.by_model)
        .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
        .forEach(([model, r]) =>
          rows.push([model, String(r.calls), String(r.input_tokens), String(r.output_tokens), fmt(r.cost_usd)])
        );
      rows.push([]);
    }

    if (Object.keys(detailData.by_day).length > 0) {
      rows.push(["--- Por día ---"]);
      rows.push(["Día", "Llamadas", "Costo USD"]);
      Object.entries(detailData.by_day)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .forEach(([day, r]) => rows.push([day, String(r.calls), fmt(r.cost_usd)]));
    }

    const csv = rows.map((row) => row.map(q).join(",")).join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `uso-ia_detalle_${fnLabel.replace(/[^a-zA-Z0-9]/g, "_")}_${dateRange.from}_${dateRange.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function load() {
    setLoading(true);
    setError(null);
    setData(null);
    try {
      const url = `/api/admin/ai-usage?from=${dateRange.from}&to=${dateRange.to}`;
      const r = await fetch(url, { cache: "no-store" });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error ?? "Error");
      setData(json);
    } catch (e: any) {
      setError(e.message);
    }
    setLoading(false);
  }

  async function loadFunctionDetail(fn: string) {
    setDetailLoading(true);
    try {
      let url = `/api/admin/ai-usage/function-detail?function=${fn}&from=${dateRange.from}&to=${dateRange.to}`;
      const r = await fetch(url, { cache: "no-store" });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error ?? "Error");
      setDetailData(json);
      setDetailFn(fn);
    } catch (e: any) {
      console.error(e);
    }
    setDetailLoading(false);
  }

  useEffect(() => {
    load();
  }, [filterType, customDates]);

  const byFn     = data ? Object.entries(data.by_function).sort((a, b) => b[1].cost_usd - a[1].cost_usd) : [];
  const byClient = data ? Object.entries(data.by_client).sort((a, b) => b[1].cost_usd - a[1].cost_usd) : [];
  const byUser   = data ? Object.entries(data.by_user ?? {}).sort((a, b) => b[1].cost_usd - a[1].cost_usd) : [];
  const byModel  = data ? Object.entries(data.by_model).sort((a, b) => b[1].cost_usd - a[1].cost_usd) : [];
  const byDay    = data ? Object.entries(data.by_day ?? {}).sort((a, b) => a[0].localeCompare(b[0])) : [];

  // Calcular costo promedio por llamada
  const avgCostPerCall = data && data.total_calls > 0 ? data.total_cost_usd / data.total_calls : 0;
  const avgTokensOut   = data && data.total_calls > 0 ? data.total_output_tokens / data.total_calls : 0;

  // Encontrar función más costosa
  const mostExpensive = data && data.top_functions_by_cost.length > 0 ? data.top_functions_by_cost[0] : null;

  return (
    <div className="space-y-6 max-w-6xl">
      <header>
        <div className="label">Admin</div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <IconSparkles size={22} style={{ color: "#62E0D8" }} /> Informe de Uso de IA
        </h1>
        <p className="text-sm text-ink-muted mt-0.5">Análisis detallado de tokens, costo y patrones de consumo por función, cliente y modelo.</p>
      </header>

      {/* Costos por área, proceso, dueño y cliente (registro por proceso, dic-2026) */}
      <CostosIa />

      {/* Filtro de período */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: "hoy", label: "Hoy" },
            { id: "ayer", label: "Ayer" },
            { id: "esta-semana", label: "Esta semana" },
            { id: "semana-pasada", label: "Semana pasada" },
            { id: "este-mes", label: "Este mes" },
            { id: "mes-pasado", label: "Mes pasado" },
            { id: "ultimos-30", label: "Últimos 30 días" },
          ].map((filter) => (
            <button
              key={filter.id}
              onClick={() => { setFilterType(filter.id); setShowCustom(false); }}
              className={`btn text-sm ${filterType === filter.id && !showCustom ? "bg-brand text-white" : "bg-white border border-[#E5E2F0] text-ink"}`}
            >
              {filter.label}
            </button>
          ))}
          <button
            onClick={() => setShowCustom(!showCustom)}
            className={`btn text-sm ${showCustom ? "bg-brand text-white" : "bg-white border border-[#E5E2F0] text-ink"}`}
          >
            📅 Personalizado
          </button>
          <div className="ml-auto flex items-center gap-2">
            <div className="relative" ref={exportMenuRef}>
              <button
                onClick={() => setShowExportMenu((v) => !v)}
                className="btn bg-white border border-[#E5E2F0] text-ink"
                disabled={!data}
              >
                <IconDownload size={14} />
                Exportar CSV ▾
              </button>
              {showExportMenu && (
                <div className="absolute right-0 top-full mt-1 bg-white border border-[#E5E2F0] rounded-lg shadow-lg z-20 w-56 p-3 space-y-2">
                  <p className="text-xs font-semibold text-ink-muted uppercase tracking-wide mb-2">Secciones a exportar</p>
                  {([
                    ["resumen",   "Resumen del período"],
                    ["funciones", "Por función"],
                    ["clientes",  "Por cliente"],
                    ["usuarios",  "Por usuario"],
                    ["modelos",   "Por modelo"],
                    ["dias",      "Por día"],
                  ] as [keyof typeof exportSections, string][]).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 text-sm text-ink cursor-pointer hover:text-brand">
                      <input
                        type="checkbox"
                        checked={exportSections[key]}
                        onChange={(e) => setExportSections((s) => ({ ...s, [key]: e.target.checked }))}
                        className="accent-brand"
                      />
                      {label}
                    </label>
                  ))}
                  <div className="pt-2 border-t border-[#E5E2F0] flex gap-2">
                    <button
                      onClick={exportCSV}
                      disabled={!Object.values(exportSections).some(Boolean)}
                      className="btn text-xs flex-1 disabled:opacity-40"
                      style={{ background: "#251762", color: "#62E0D8" }}
                    >
                      Descargar
                    </button>
                    <button
                      onClick={() => setShowExportMenu(false)}
                      className="btn text-xs bg-white border border-[#E5E2F0] text-ink"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
            <button onClick={() => load()} className="btn bg-white border border-[#E5E2F0] text-ink" disabled={loading}>
              {loading ? <IconLoader2 size={14} className="animate-spin" /> : <IconRefresh size={14} />}
              Refrescar
            </button>
          </div>
        </div>

        {/* Selector de fecha personalizada */}
        {showCustom && (
          <div className="card bg-blue-50 border border-blue-200 p-4 flex items-end gap-3">
            <div className="flex-1">
              <label className="text-sm font-medium text-ink mb-1 block">Desde</label>
              <input
                type="date"
                value={customDates?.from ?? ""}
                onChange={(e) => setCustomDates({ from: e.target.value, to: customDates?.to ?? "" })}
                className="border border-[#E5E2F0] rounded px-3 py-2 text-sm w-full"
              />
            </div>
            <div className="flex-1">
              <label className="text-sm font-medium text-ink mb-1 block">Hasta</label>
              <input
                type="date"
                value={customDates?.to ?? ""}
                onChange={(e) => setCustomDates({ from: customDates?.from ?? "", to: e.target.value })}
                className="border border-[#E5E2F0] rounded px-3 py-2 text-sm w-full"
              />
            </div>
            <button
              onClick={() => { if (customDates?.from && customDates?.to) load(); }}
              disabled={!customDates?.from || !customDates?.to || loading}
              className="btn bg-brand text-white disabled:opacity-50"
            >
              {loading ? <IconLoader2 size={14} className="animate-spin" /> : "Aplicar"}
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="card border border-red-200 bg-red-50 text-red-700 text-sm flex items-center gap-2">
          <IconAlertCircle size={15} /> {error}
        </div>
      )}

      {loading && !data && (
        <div className="flex items-center gap-2 text-ink-muted py-12 justify-center">
          <IconLoader2 size={20} className="animate-spin" style={{ color: "#62E0D8" }} />
          Cargando datos…
        </div>
      )}

      {data && (
        <>
          {/* RESUMEN PRINCIPAL */}
          <div className="grid grid-cols-4 gap-4">
            {[
              { label: "Costo total (USD)", value: `$${fmt(data.total_cost_usd)}`, icon: "💰" },
              { label: "Llamadas totales", value: data.total_calls.toLocaleString(), icon: "📞" },
              { label: "Costo / llamada", value: `$${fmt(avgCostPerCall)}`, icon: "🎯" },
              { label: "Tokens output promedio", value: fmtTokens(avgTokensOut), icon: "📊" },
            ].map((s) => (
              <div key={s.label} className="card px-5 py-4">
                <div className="text-xs text-ink-muted mb-1">{s.label}</div>
                <div className="text-2xl font-semibold text-[#251762]">{s.value}</div>
              </div>
            ))}
          </div>

          {/* TOKENS TOTALES */}
          <div className="card px-5 py-4">
            <p className="text-sm font-semibold text-ink mb-3">Distribución de tokens</p>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-ink-muted mb-1">Tokens entrada (input)</p>
                <p className="text-xl font-semibold text-[#251762]">{fmtTokens(data.total_input_tokens)}</p>
              </div>
              <div>
                <p className="text-xs text-ink-muted mb-1">Tokens salida (output)</p>
                <p className="text-xl font-semibold text-[#251762]">{fmtTokens(data.total_output_tokens)}</p>
              </div>
            </div>
            <div className="mt-3 w-full bg-[#F0EEF8] rounded h-2 overflow-hidden flex">
              <div
                className="bg-blue-500"
                style={{ width: `${(data.total_input_tokens / (data.total_input_tokens + data.total_output_tokens)) * 100}%` }}
              />
              <div className="bg-orange-500" />
            </div>
            <p className="text-xs text-ink-muted mt-2">
              Input: {((data.total_input_tokens / (data.total_input_tokens + data.total_output_tokens)) * 100).toFixed(1)}% |
              Output: {((data.total_output_tokens / (data.total_input_tokens + data.total_output_tokens)) * 100).toFixed(1)}%
            </p>
          </div>

          {/* TOP INSIGHT */}
          {mostExpensive && (
            <button
              onClick={() => loadFunctionDetail(mostExpensive[0])}
              className="card bg-gradient-to-r from-orange-50 to-yellow-50 border border-orange-200 px-5 py-4 w-full text-left hover:shadow-md transition cursor-pointer"
            >
              <p className="text-xs text-orange-700 font-semibold uppercase tracking-wide mb-2">⚠️ Mayor consumidor de recursos (click para análisis detallado)</p>
              <p className="text-lg font-semibold text-orange-900">{FUNCTION_LABELS[mostExpensive[0]] ?? mostExpensive[0]}</p>
              <p className="text-sm text-orange-700 mt-1">
                ${fmt(mostExpensive[1].cost_usd)} ({mostExpensive[1].calls} llamadas) ·
                {((mostExpensive[1].cost_usd / data.total_cost_usd) * 100).toFixed(1)}% del costo total
              </p>
            </button>
          )}

          {/* SECCIÓN AGENTE SDR */}
          {(() => {
            // Combinar agente_contenido_chat (viejo /chat) + agente_contenido_v2 (nuevo /chat-v2)
            const sdrV2   = data.by_function["agente_contenido_v2"];
            const sdrChat = data.by_function["agente_contenido_chat"];
            const totalCalls = (sdrV2?.calls ?? 0) + (sdrChat?.calls ?? 0);
            if (totalCalls === 0) return null;

            const totalCost  = (sdrV2?.cost_usd ?? 0) + (sdrChat?.cost_usd ?? 0);
            const costPerMsg = totalCalls > 0 ? totalCost / totalCalls : 0;

            return (
              <div className="card overflow-hidden border-2" style={{ borderColor: "#62E0D8" }}>
                <div className="px-5 py-3 border-b border-[#E5E2F0] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span style={{ color: "#62E0D8" }}>🤖</span>
                    <p className="font-semibold text-sm text-ink">Agente SDR — uso del período</p>
                    {sdrChat && sdrV2 && (
                      <span className="text-[11px] text-ink-muted">(chat + chat-v2 combinados)</span>
                    )}
                  </div>
                  <button
                    onClick={() => loadFunctionDetail("agente_contenido_v2,agente_contenido_chat")}
                    className="btn text-xs"
                    style={{ background: "#251762", color: "#62E0D8" }}
                  >
                    Ver desglose por cliente y SDR
                  </button>
                </div>

                {/* KPIs del agente */}
                <div className="grid grid-cols-4 gap-0 divide-x divide-[#E5E2F0]">
                  {[
                    { label: "Mensajes generados", value: totalCalls.toLocaleString() },
                    { label: "Costo total (USD)", value: `$${fmt(totalCost)}` },
                    { label: "Costo por mensaje", value: `$${fmt(costPerMsg)}` },
                    { label: "Costo por mensaje (CLP)", value: `$${Math.round(costPerMsg * 950).toLocaleString()}` },
                  ].map((s) => (
                    <div key={s.label} className="px-5 py-4">
                      <div className="text-xs text-ink-muted mb-1">{s.label}</div>
                      <div className="text-xl font-semibold text-[#251762]">{s.value}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* GRÁFICO DE TENDENCIA TEMPORAL */}
          {byDay.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-[#E5E2F0] flex items-center gap-2">
                <IconTrendingUp size={16} style={{ color: "#62E0D8" }} />
                <p className="font-semibold text-sm text-ink">Tendencia de costo por día</p>
              </div>
              <div className="p-5">
                <div className="flex items-end gap-1 h-32 justify-between">
                  {byDay.map(([day, row]) => {
                    const maxCost = Math.max(...byDay.map(([_, r]) => r.cost_usd));
                    const height = (row.cost_usd / maxCost) * 100;
                    return (
                      <div key={day} className="flex flex-col items-center flex-1 gap-1">
                        <div
                          className="w-full bg-blue-400 rounded-sm hover:bg-blue-600 transition"
                          style={{ height: `${Math.max(5, height)}%` }}
                          title={`${day}: $${fmt(row.cost_usd, 2)}`}
                        />
                        <span className="text-[10px] text-ink-muted">{day.slice(5)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* DESGLOSE POR MODELO */}
          {byModel.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-[#E5E2F0] flex items-center gap-2">
                <IconCpu size={16} style={{ color: "#62E0D8" }} />
                <p className="font-semibold text-sm text-ink">Uso por modelo de Claude</p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2F0]">
                    <th className="text-left px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Modelo</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Llamadas</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Tokens in</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Tokens out</th>
                    <th className="text-right px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo USD</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">% del costo</th>
                  </tr>
                </thead>
                <tbody>
                  {byModel.map(([model, row]) => (
                    <tr key={model} className="border-b border-[#F0EEF8] last:border-0">
                      <td className="px-5 py-2.5 text-ink font-medium">{model}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{row.calls.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{fmtTokens(row.input_tokens)}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{fmtTokens(row.output_tokens)}</td>
                      <td className="px-5 py-2.5 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{((row.cost_usd / data.total_cost_usd) * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* DESGLOSE POR USUARIO */}
          {byUser.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-[#E5E2F0] flex items-center gap-2">
                <span style={{ color: "#62E0D8" }}>👤</span>
                <p className="font-semibold text-sm text-ink">Costo por usuario ($$)</p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2F0]">
                    <th className="text-left px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Usuario</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Llamadas</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo USD</th>
                    <th className="text-right px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">% del total</th>
                  </tr>
                </thead>
                <tbody>
                  {byUser.map(([id, row]) => (
                    <tr key={id} className="border-b border-[#F0EEF8] last:border-0">
                      <td className="px-5 py-2.5 text-ink font-medium text-sm">{row.email}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{row.calls.toLocaleString()}</td>
                      <td className="px-5 py-2.5 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                      <td className="px-5 py-2.5 text-right text-ink-muted font-medium">{((row.cost_usd / data.total_cost_usd) * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* TOP 10 FUNCIONES MÁS COSTOSAS */}
          {data.top_functions_by_cost.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-[#E5E2F0]">
                <p className="font-semibold text-sm text-ink">🔴 Top 10: Funciones más costosas</p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2F0]">
                    <th className="text-left px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Función</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Llamadas</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo USD</th>
                    <th className="text-right px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">% del total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.top_functions_by_cost.map(([fn, row]) => (
                    <tr key={fn} className="border-b border-[#F0EEF8] last:border-0">
                      <td className="px-5 py-2.5 text-ink font-medium">{FUNCTION_LABELS[fn] ?? fn}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{row.calls.toLocaleString()}</td>
                      <td className="px-5 py-2.5 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                      <td className="px-5 py-2.5 text-right text-ink-muted font-medium">{((row.cost_usd / data.total_cost_usd) * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* TOP 10 FUNCIONES MÁS FRECUENTES */}
          {data.top_functions_by_calls.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-[#E5E2F0]">
                <p className="font-semibold text-sm text-ink">🟢 Top 10: Funciones más frecuentes</p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2F0]">
                    <th className="text-left px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Función</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Llamadas</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo / llamada</th>
                    <th className="text-right px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.top_functions_by_calls.map(([fn, row]) => (
                    <tr key={fn} className="border-b border-[#F0EEF8] last:border-0">
                      <td className="px-5 py-2.5 text-ink font-medium">{FUNCTION_LABELS[fn] ?? fn}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{row.calls.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">${fmt(row.cost_usd / row.calls)}</td>
                      <td className="px-5 py-2.5 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* DESGLOSE POR CLIENTE */}
          {byClient.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-[#E5E2F0]">
                <p className="font-semibold text-sm text-ink">Desglose por cliente</p>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2F0]">
                    <th className="text-left px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Cliente</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Llamadas</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo / llamada</th>
                    <th className="text-right px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo USD</th>
                    <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">% del total</th>
                  </tr>
                </thead>
                <tbody>
                  {byClient.map(([id, row]) => (
                    <tr key={id} className="border-b border-[#F0EEF8] last:border-0">
                      <td className="px-5 py-2.5 text-ink font-medium">{row.name}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{row.calls.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">${fmt(row.cost_usd / row.calls)}</td>
                      <td className="px-5 py-2.5 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                      <td className="px-4 py-2.5 text-right text-ink-muted">{((row.cost_usd / data.total_cost_usd) * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* DESGLOSE COMPLETO POR FUNCIÓN */}
          {byFn.length > 0 && (
            <div className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-[#E5E2F0]">
                <p className="font-semibold text-sm text-ink">Desglose completo por función</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E5E2F0]">
                      <th className="text-left px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Función</th>
                      <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Llamadas</th>
                      <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Tokens in</th>
                      <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Tokens out</th>
                      <th className="text-right px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo / llamada</th>
                      <th className="text-right px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Costo USD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byFn.map(([fn, row]) => (
                      <tr key={fn} className="border-b border-[#F0EEF8] last:border-0">
                        <td className="px-5 py-2.5 text-ink font-medium">{FUNCTION_LABELS[fn] ?? fn}</td>
                        <td className="px-4 py-2.5 text-right text-ink-muted">{row.calls.toLocaleString()}</td>
                        <td className="px-4 py-2.5 text-right text-ink-muted">{fmtTokens(row.input_tokens)}</td>
                        <td className="px-4 py-2.5 text-right text-ink-muted">{fmtTokens(row.output_tokens)}</td>
                        <td className="px-4 py-2.5 text-right text-ink-muted text-xs">${fmt(row.cost_usd / row.calls)}</td>
                        <td className="px-5 py-2.5 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {data.total_calls === 0 && (
            <div className="card px-5 py-10 text-center text-ink-muted text-sm">
              No hay registros en este período. El logging empieza a registrar desde ahora.
            </div>
          )}
        </>
      )}

      {/* MODAL DE ANÁLISIS DETALLADO */}
      {detailFn && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-[#E5E2F0] px-6 py-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-orange-700 font-semibold uppercase">Análisis detallado — {dateRange.from} → {dateRange.to}</p>
                <h2 className="text-xl font-semibold text-ink">
                  {detailFn === "agente_contenido_v2,agente_contenido_chat"
                    ? "Agente SDR (chat + chat-v2 combinados)"
                    : (FUNCTION_LABELS[detailFn] ?? detailFn)}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {detailData && (
                  <button
                    onClick={exportDetailCSV}
                    className="btn bg-white border border-[#E5E2F0] text-ink text-sm"
                  >
                    <IconDownload size={14} />
                    Exportar CSV
                  </button>
                )}
                <button
                  onClick={() => { setDetailFn(null); setDetailData(null); }}
                  className="text-ink-muted hover:text-ink text-2xl leading-none"
                >
                  ✕
                </button>
              </div>
            </div>

            {detailLoading ? (
              <div className="p-6 text-center">
                <IconLoader2 size={24} className="animate-spin mx-auto mb-2" style={{ color: "#62E0D8" }} />
                Cargando detalles…
              </div>
            ) : detailData ? (
              <div className="p-6 space-y-6">
                {/* RESUMEN RÁPIDO */}
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { label: "Costo total", value: `$${fmt(detailData.total_cost_usd, 2)}` },
                    { label: "Llamadas", value: detailData.total_calls },
                    { label: "Costo / llamada", value: `$${fmt(detailData.total_cost_usd / detailData.total_calls, 4)}` },
                  ].map((s) => (
                    <div key={s.label} className="bg-[#F8F7FC] p-3 rounded">
                      <p className="text-xs text-ink-muted mb-1">{s.label}</p>
                      <p className="text-lg font-semibold text-[#251762]">{s.value}</p>
                    </div>
                  ))}
                </div>

                {/* MÉTRICAS DE METADATA — solo si hay datos reales */}
                {detailData.metadata_stats && (detailData.metadata_stats.total_contacts !== null || detailData.metadata_stats.total_companies !== null) && (
                  <div className="bg-gradient-to-r from-blue-50 to-cyan-50 border border-blue-200 rounded p-4">
                    <p className="text-sm font-semibold text-ink mb-3">📊 Métricas de impacto</p>
                    <div className="grid grid-cols-2 gap-3">
                      {[
                        { label: "Contactos procesados", value: detailData.metadata_stats.total_contacts ?? null },
                        { label: "Empresas procesadas", value: detailData.metadata_stats.total_companies ?? null },
                        { label: "Costo por contacto", value: detailData.metadata_stats.avg_cost_per_contact !== null && detailData.metadata_stats.avg_cost_per_contact !== undefined ? `$${fmt(detailData.metadata_stats.avg_cost_per_contact)}` : null },
                        { label: "Tokens por contacto", value: detailData.metadata_stats.avg_tokens_per_contact !== null && detailData.metadata_stats.avg_tokens_per_contact !== undefined ? fmtTokens(detailData.metadata_stats.avg_tokens_per_contact) : null },
                      ].map((s) => (
                        <div key={s.label}>
                          <p className="text-xs text-blue-700 mb-1">{s.label}</p>
                          <p className="text-lg font-semibold text-blue-900">{s.value === null ? 'null' : s.value}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* DESGLOSE POR CLIENTE */}
                {Object.keys(detailData.by_client).length > 0 && (
                  <div className="border border-[#E5E2F0] rounded overflow-hidden">
                    <div className="bg-[#F8F7FC] px-4 py-2 border-b border-[#E5E2F0]">
                      <p className="text-sm font-semibold text-ink">Consumo por cliente</p>
                    </div>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E2F0]">
                          <th className="text-left px-4 py-2 text-[11px] font-semibold text-ink-muted">Cliente</th>
                          <th className="text-right px-4 py-2 text-[11px] font-semibold text-ink-muted">Llamadas</th>
                          <th className="text-right px-4 py-2 text-[11px] font-semibold text-ink-muted">Costo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(detailData.by_client)
                          .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
                          .map(([id, row]) => (
                            <tr key={id} className="border-b border-[#F0EEF8] last:border-0">
                              <td className="px-4 py-2 text-ink font-medium">{row.name}</td>
                              <td className="px-4 py-2 text-right text-ink-muted">{row.calls}</td>
                              <td className="px-4 py-2 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* DESGLOSE POR SDR/USUARIO */}
                {detailData.by_user && Object.keys(detailData.by_user).length > 0 && (
                  <div className="border border-[#E5E2F0] rounded overflow-hidden">
                    <div className="bg-[#F8F7FC] px-4 py-2 border-b border-[#E5E2F0]">
                      <p className="text-sm font-semibold text-ink">Uso por SDR</p>
                    </div>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E2F0]">
                          <th className="text-left px-4 py-2 text-[11px] font-semibold text-ink-muted">SDR</th>
                          <th className="text-right px-4 py-2 text-[11px] font-semibold text-ink-muted">Mensajes</th>
                          <th className="text-right px-4 py-2 text-[11px] font-semibold text-ink-muted">Costo USD</th>
                          <th className="text-right px-4 py-2 text-[11px] font-semibold text-ink-muted">Costo / mensaje</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(detailData.by_user)
                          .sort((a, b) => b[1].calls - a[1].calls)
                          .map(([id, row]) => (
                            <tr key={id} className="border-b border-[#F0EEF8] last:border-0">
                              <td className="px-4 py-2 text-ink font-medium">{row.email.split("@")[0]}</td>
                              <td className="px-4 py-2 text-right text-ink-muted">{row.calls}</td>
                              <td className="px-4 py-2 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                              <td className="px-4 py-2 text-right text-ink-muted">${fmt(row.calls > 0 ? row.cost_usd / row.calls : 0)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* DESGLOSE POR MODELO */}
                {Object.keys(detailData.by_model).length > 0 && (
                  <div className="border border-[#E5E2F0] rounded overflow-hidden">
                    <div className="bg-[#F8F7FC] px-4 py-2 border-b border-[#E5E2F0]">
                      <p className="text-sm font-semibold text-ink">Modelos utilizados</p>
                    </div>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[#E5E2F0]">
                          <th className="text-left px-4 py-2 text-[11px] font-semibold text-ink-muted">Modelo</th>
                          <th className="text-right px-4 py-2 text-[11px] font-semibold text-ink-muted">Llamadas</th>
                          <th className="text-right px-4 py-2 text-[11px] font-semibold text-ink-muted">Costo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(detailData.by_model)
                          .sort((a, b) => b[1].cost_usd - a[1].cost_usd)
                          .map(([model, row]) => (
                            <tr key={model} className="border-b border-[#F0EEF8] last:border-0">
                              <td className="px-4 py-2 text-ink font-medium text-xs">{model}</td>
                              <td className="px-4 py-2 text-right text-ink-muted">{row.calls}</td>
                              <td className="px-4 py-2 text-right font-semibold text-[#251762]">${fmt(row.cost_usd)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* RECOMENDACIONES */}
                <div className="bg-green-50 border border-green-200 rounded p-4">
                  <p className="text-sm font-semibold text-green-900 mb-2">💡 Recomendaciones de optimización</p>
                  <ul className="text-sm text-green-800 space-y-1 list-disc list-inside">
                    <li>
                      {detailData.by_model['claude-sonnet-4-6'] && detailData.by_model['claude-sonnet-4-6'].calls > detailData.total_calls * 0.5
                        ? "Considerar usar Haiku para pre-filtros o validaciones básicas (reducir 80% del costo)"
                        : "Modelo optimizado para complejidad requerida"}
                    </li>
                    <li>
                      {detailData.total_cost_usd / detailData.total_calls > 0.05
                        ? "El costo por llamada es alto. Revisar si el prompt puede ser más conciso o si se puede usar caching"
                        : "Costo por llamada dentro de lo esperado"}
                    </li>
                    <li>
                      {detailData.metadata_stats && detailData.metadata_stats.total_contacts && detailData.metadata_stats.total_contacts > 0 && detailData.metadata_stats.avg_cost_per_contact && detailData.metadata_stats.avg_cost_per_contact > 0.01
                        ? "Implementar batch processing para procesar múltiples contactos por llamada"
                        : "Batching ya está optimizado o sin datos de metadata"}
                    </li>
                  </ul>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
