"use client";

import { resolveDataset } from "@/lib/radarAbm/fetchDataset";
import { ALL_SUBS, ALL_SUBS_LABEL, mergeDatasets } from "@/lib/radarAbm/mergeSubs";
import { runRadarSync } from "@/lib/radarAbm/clientSync";
import "@/components/radar/radar.css";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IconAlertCircle, IconLoader2, IconRefresh, IconSettings } from "@tabler/icons-react";
import { useClient, ALL_CLIENTS } from "@/lib/clientContext";
import { PARTS, PART_SLUGS } from "@/lib/radarAbm/render";
import { DEFAULT_CONFIG } from "@/lib/radarAbm/dictionaries";
import type { RadarConfig, RadarDataset } from "@/lib/radarAbm/types";
import RadarReport, { visibleParts } from "@/components/radar/RadarReport";
import { PART_ICONS } from "@/components/radar/partIcons";
import DemoPulso from "@/components/demoMode/DemoPulso";

// Análisis → Pulso ABM: informe ABM integral por cliente (cuenta → contactos
// → actividad → conversación → interés → reunión → seguimiento →
// oportunidad). Mide cuentas, profundidad e inteligencia de mercado; no
// reemplaza el reporte de productividad SDR (Células SDR). Un cliente a la
// vez: los clientes no se comparan entre sí. Es la misma vista que el
// cliente ve en su portal (/portal/radar), más el anexo de validación.

type ApiResponse = {
  dataset: RadarDataset | null;
  syncedAt?: string | null;
  warnings?: string[];
  stats?: Record<string, number> | null;
  settings?: { portal_enabled: boolean };
  master?: { active: boolean; text: string };
  config: RadarConfig;
  error?: string;
  // Varios clientes dentro del mismo HubSpot: un informe por cada uno
  subs?: { name: string; url: string; warnings: string[]; mapping?: RadarDataset["mapping"]; syncedAt: string | null }[];
};

export default function RadarAbmPage() {
  const { currentClient, demoMode } = useClient();
  // Modo Demo: informe del cliente ficticio (no se consulta ningún cliente real)
  const clientId = currentClient && currentClient.id !== ALL_CLIENTS.id && !demoMode ? currentClient.id : null;
  const [view, setView] = useState(0);
  const [demo, setDemo] = useState(false);
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  useEffect(() => { setSub(null); }, [clientId]);

  // Última vista vista (preferencia local)
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem("radar-view"));
      if (Number.isInteger(v) && v >= 0 && v < PARTS.length) setView(v);
    } catch { /* sin almacenamiento */ }
  }, []);
  const changeView = (v: number) => {
    setView(v);
    try { localStorage.setItem("radar-view", String(v)); } catch { /* sin almacenamiento */ }
  };

  const load = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/radar-abm?client_id=${clientId}${demo ? "&demo=1" : ""}`, { cache: "no-store" });
      const j = (await r.json()) as ApiResponse;
      if (!r.ok || j.error) throw new Error(j.error || `Error ${r.status}`);
      if (j.subs?.length && !demo) {
        const fb = (j as any).feedback;
        const load1 = (x: NonNullable<ApiResponse["subs"]>[number]) =>
          resolveDataset({ datasetUrl: x.url, datasetExtra: { warnings: x.warnings, mapping: x.mapping }, feedback: fb }).then((ds) => ({ name: x.name, ds: ds ? { ...ds, syncedAt: x.syncedAt } : null }));
        if (j.subs.length > 1 && (sub ?? ALL_SUBS) === ALL_SUBS) {
          // Todos los clientes de la cuenta en un solo informe (el País y el selector filtran)
          const parts = await Promise.all(j.subs.map(load1));
          const dataset = mergeDatasets(parts.filter((p) => p.ds) as { name: string; ds: RadarDataset }[]);
          setData({ ...j, dataset, warnings: dataset?.warnings ?? [], syncedAt: dataset?.syncedAt ?? null });
        } else {
          const pick = j.subs.find((x) => x.name === sub) ?? j.subs[0];
          const dataset = await resolveDataset({ datasetUrl: pick.url, datasetExtra: { warnings: pick.warnings, mapping: pick.mapping }, feedback: fb });
          setData({ ...j, dataset, warnings: pick.warnings, syncedAt: pick.syncedAt });
        }
      } else setData({ ...j, dataset: await resolveDataset(j as any) });
    } catch (e) {
      setError((e as Error).message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [clientId, demo, sub]);

  useEffect(() => { setSyncMsg(null); load(); }, [load]);

  async function sync() {
    if (!clientId) return;
    setSyncing(true);
    setError(null);
    setSyncMsg(null);
    try {
      const res = await runRadarSync(clientId, (m) => setSyncMsg(m));
      if (!res.ok) throw new Error(res.message);
      setSyncMsg(res.message);
      setDemo(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }

  if (demoMode) return <DemoPulso view={view} onView={changeView} />;

  if (!clientId) {
    return (
      <div className="ra-root">
        <h1 className="text-2xl font-semibold" style={{ color: "#251762" }}>Pulso ABM</h1>
        <div className="ra-empty" style={{ marginTop: 16 }}>
          Elige un cliente en el menú lateral: el Pulso ABM se lee un cliente a la vez (los universos e ICP de cada cliente no son comparables).
        </div>
      </div>
    );
  }

  const parts = visibleParts("internal");
  const subs = !demo ? data?.subs ?? [] : [];
  const actions = (
    <>
      {subs.length > 1 && (
        <select className="ra-select" aria-label="Cliente de la cuenta" value={sub ?? ALL_SUBS} onChange={(e) => setSub(e.target.value)} title="Esta cuenta de HubSpot tiene varios clientes">
          <option value={ALL_SUBS}>{ALL_SUBS_LABEL}</option>
          {subs.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
        </select>
      )}
      {/* «Ver datos demo» se quitó: lo reemplaza el interruptor Demo del menú (dic-2026) */}
      <button className="ra-btn pri" onClick={sync} disabled={syncing} title="Sincroniza este cliente desde HubSpot">
        {syncing ? <IconLoader2 size={15} className="animate-spin" /> : <IconRefresh size={15} />} {syncing ? "Actualizando…" : "Actualizar"}
      </button>
      <Link href="/analisis/radar-abm/configuracion" className="ra-btn" title="Metas, pesos, tramos, cargos y propiedades de HubSpot">
        <IconSettings size={15} />
      </Link>
    </>
  );

  return (
    <div className="ra-root">
      <div className="ra-layout">
        <nav className="ra-nav" aria-label="Partes del informe">
          <div className="ra-grp">Informe</div>
          {parts.map((i) => {
            const Icon = PART_ICONS[i];
            return (
              <div key={i} style={{ display: "contents" }}>
                {PART_SLUGS[i] === "tablas-maestras" && <div className="ra-grp">Datos</div>}
                <button className={i === view ? "on" : ""} onClick={() => changeView(i)}>
                  <Icon size={16} stroke={1.6} /> <span>{PARTS[i][1]}</span>
                </button>
              </div>
            );
          })}
        </nav>
        <div style={{ minWidth: 0 }}>
          {error && <div className="ra-banner err"><IconAlertCircle size={16} /> {error}</div>}
          {syncMsg && <div className="ra-banner info">{syncMsg}</div>}
          {!demo && data?.warnings && data.warnings.length > 0 && (
            <details className="ra-banner warn" style={{ display: "block" }}>
              <summary style={{ cursor: "pointer" }}>Avisos de la última sincronización ({data.warnings.length})</summary>
              <ul className="clean" style={{ marginTop: 6 }}>{data.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </details>
          )}
          {!demo && data?.dataset && data.syncedAt && Date.now() - new Date(data.syncedAt).getTime() > 36 * 3600_000 && (
            <div className="ra-banner warn">
              La última sincronización es del {new Date(data.syncedAt).toLocaleDateString("es-CL", { timeZone: "America/Santiago" })}: el informe no incluye lo posterior (meses, reuniones nuevas). Pulsa “Actualizar”; si falla, el mensaje dice por qué.
              {((data as any).cron ?? []).filter((c: any) => c.state && c.state !== "ok").map((c: any, i: number) => (
                <div key={i} style={{ marginTop: 4 }}>
                  Sincronización automática{c.sub ? ` (${c.sub})` : ""} del {new Date(c.at).toLocaleString("es-CL", { timeZone: "America/Santiago" })}: {c.state === "started" ? "no terminó (se pasó de los 5 minutos)" : c.state === "skipped" ? `saltada — ${c.detail}` : `falló — ${c.detail}`}
                </div>
              ))}
            </div>
          )}
          {!demo && data?.master && !data.master.active && (
            <div className="ra-banner warn">{data.master.text} No se sincroniza ni se muestra en el portal mientras no esté activo.</div>
          )}
          {!demo && data?.settings && !data.settings.portal_enabled && (
            <div className="ra-banner info">Este informe está oculto en el portal del cliente (Configuración → Cliente → Pulso ABM).</div>
          )}
          <div style={{ height: 10 }} />
          {loading && !data ? (
            <div className="ra-empty"><IconLoader2 size={18} className="animate-spin" /> Cargando…</div>
          ) : data?.dataset ? (
            <RadarReport dataset={data.dataset} config={data.config ?? DEFAULT_CONFIG} view={view} onView={changeView} audience="internal" actions={actions} clientId={clientId} />
          ) : data ? (
            <div className="ra-empty">
              <b style={{ color: "var(--ink)" }}>{currentClient?.name} todavía no tiene datos sincronizados.</b>
              <span>Pulsa “Actualizar” para leer su universo desde HubSpot.</span>
              <div className="ra-actions" style={{ marginTop: 6 }}>{actions}</div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
