"use client";

import "./radar.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconAlertTriangle, IconArrowLeft, IconArrowRight, IconMoon, IconSun } from "@tabler/icons-react";
import { addDays, compute, dmy, filterDataset, mondayOf, N, NO_IND, NO_WL, periodMonths } from "@/lib/radarAbm/engine";
import { billingCell, FEEDBACK_TABS, INTERNAL_PARTS, LEADS, PARTS, PART_SLUGS, REACT_SECTIONS, render, sec, type BillingMarks } from "@/lib/radarAbm/render";
import type { RadarConfig, RadarDataset } from "@/lib/radarAbm/types";
import MasterTables from "./MasterTables";
import WishlistWorkspace from "@/components/wishlist/WishlistWorkspace";
import KamInsights from "./KamInsights";
import MarketVoice from "./MarketVoice";
import Objections from "./Objections";
import InterestSignals from "./InterestSignals";
import IcpPanel from "./IcpPanel";
import FeedbackPanel from "./FeedbackPanel";
import PeithoPanel from "@/components/peitho/PeithoPanel";
import MeetingShots from "@/components/feedback/MeetingShots";

// Informe Pulso ABM de un cliente (una vista = una parte del informe, con
// sus secciones numeradas). Lo usan la vista interna (Análisis → Pulso ABM)
// y el portal de clientes. El cálculo corre en el navegador sobre el set de
// datos sincronizado (lib/radarAbm/engine.ts) y el HTML de cada sección sale
// de lib/radarAbm/render.ts, igual que en el prototipo.

export type RadarAudience = "internal" | "portal";

// Secciones React que se ven como el resto del informe (estilos de .ra-root)
const NATIVE_REACT = new Set(["voz-llamadas", "objeciones", "senales"]);

// Partes visibles: el anexo de validación de datos es solo interno
// Partes visibles: el anexo de validación de datos y la inteligencia (KAM) son solo internos
export const visibleParts = (audience: RadarAudience) => PARTS.map((_, i) => i).filter((i) => audience === "internal" || !INTERNAL_PARTS.has(PART_SLUGS[i]));

const MONTHS_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
function periodLabel(ds: RadarDataset) {
  const ms = periodMonths(ds.period, ds.generated);
  const a = ms[0], b = ms[ms.length - 1];
  const lab = (m: string) => MONTHS_ES[Number(m.slice(5, 7)) - 1];
  return a.slice(0, 4) === b.slice(0, 4) ? `${lab(a)}–${lab(b)} ${b.slice(0, 4)}` : `${lab(a)} ${a.slice(0, 4)}–${lab(b)} ${b.slice(0, 4)}`;
}
const monthName = (mo: string) => `${MONTHS_ES[Number(mo.slice(5, 7)) - 1]} ${mo.slice(0, 4)}`;
const lastOfMonth = (mo: string) => new Date(Date.UTC(Number(mo.slice(0, 4)), Number(mo.slice(5, 7)), 0)).toISOString().slice(0, 10);

// Selector de fechas: todo el período, un trimestre (Q1–Q4, pedido de BullsEye
// para Nisum, nov-2026), un mes, una semana (lunes a domingo) o un día
type DateGran = "" | "quarter" | "month" | "week" | "day";
const quarterOf = (mo: string) => `${mo.slice(0, 4)}-Q${Math.floor((Number(mo.slice(5, 7)) - 1) / 3) + 1}`;
const quarterLabel = (q: string) => `${q.slice(5)} ${q.slice(0, 4)}`;
function dateRange(gran: DateGran, value: string): { from: string; to: string; label: string } | null {
  if (!gran || !value) return null;
  if (gran === "quarter") {
    const y = value.slice(0, 4), first = (Number(value.slice(6)) - 1) * 3 + 1;
    const m = (n: number) => `${y}-${String(n).padStart(2, "0")}`;
    return { from: m(first) + "-01", to: lastOfMonth(m(first + 2)), label: quarterLabel(value) };
  }
  if (gran === "month") return { from: value + "-01", to: lastOfMonth(value), label: monthName(value) };
  if (gran === "week") return { from: value, to: addDays(value, 6), label: `semana del ${dmy(value)}` };
  return { from: value, to: value, label: dmy(value) };
}

export default function RadarReport({
  dataset,
  config,
  view,
  onView,
  audience,
  actions,
  clientId,
  allowedParts,
  reactOverrides,
  showcase,
}: {
  dataset: RadarDataset;
  config: RadarConfig;
  view: number;
  onView: (v: number) => void;
  audience: RadarAudience;
  actions?: React.ReactNode;
  clientId?: string | null;            // vista interna: cliente para la wishlist, el ICP y el feedback
  allowedParts?: string[];             // solo estas vistas (slugs); sin él, todas las de la audiencia (ACTI: vistas del plan)
  reactOverrides?: Record<string, React.ReactNode>; // reemplaza secciones React por id (ACTI: links a sus módulos)
  showcase?: boolean;                  // Modo Demo: datos de ejemplo para mostrar (sin aviso de beta; Feedback abre en el resumen)
}) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  // Filtro SDR quitado de la barra (pedido de BullsEye); queda vacío
  const sdr = "";
  const [pais, setPais] = useState("");
  const [ind, setInd] = useState("");
  const [wl, setWl] = useState("");
  const [gran, setGran] = useState<DateGran>("");
  const [dateValue, setDateValue] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const pendingJump = useRef<string | null>(null);
  // «Por facturar» (Detalle de reuniones): solo vista interna y personas de
  // facturación (/api/radar-abm/facturar responde canBill). Los cambios se
  // aplican en el DOM y en billingRef, sin volver a armar el HTML (no se
  // pierden los filtros de la tabla).
  const [billing, setBilling] = useState<BillingMarks | null>(null);
  const billingRef = useRef<BillingMarks>({});
  useEffect(() => {
    if (audience !== "internal" || dataset.source === "demo") return;
    fetch("/api/radar-abm/facturar", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.canBill) { billingRef.current = j.marks ?? {}; setBilling({ ...billingRef.current }); } })
      .catch(() => {});
  }, [audience, dataset.source]);
  // Pantallazos de una reunión (Detalle de reuniones, vista interna): panel
  // para verlos o subirlos (lib/meetingShots.ts)
  const [shotsFor, setShotsFor] = useState<{ id: string; label: string } | null>(null);
  const shotsOn = audience === "internal" && dataset.source !== "demo";
  const shownView = useRef<number | null>(null);

  useEffect(() => {
    try { if (localStorage.getItem("radar-theme") === "dark") setTheme("dark"); } catch { /* sin almacenamiento */ }
  }, []);
  // Otro cliente: se limpian los filtros
  useEffect(() => { setPais(""); setInd(""); setWl(""); setGran(""); setDateValue(""); }, [dataset]);

  const countries = useMemo(() => Array.from(new Set(dataset.client.companies.map((c) => c.pais))).sort(), [dataset]);
  const industries = useMemo(() => Array.from(new Set(dataset.client.companies.map((c) => c.ind || NO_IND))).sort((a, b) => (a === NO_IND ? 1 : b === NO_IND ? -1 : a.localeCompare(b, "es"))), [dataset]);
  // Wishlist del cliente ("Wish List - <cliente>"): solo si alguna empresa tiene valor
  const wishlists = useMemo(() => {
    const vals = Array.from(new Set(dataset.client.companies.map((c) => c.wl).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, "es"));
    // Universo ya limitado a la wishlist (ej. Nisum, Crossnet): sin filtro
    if (dataset.client.wishlistOnly) return [];
    return vals.length ? [...vals, NO_WL] : [];
  }, [dataset]);
  // Opciones del selector de fechas dentro del período del informe (más reciente primero)
  const monthOpts = useMemo(() => periodMonths(dataset.period, dataset.generated).reverse(), [dataset]);
  const quarterOpts = useMemo(() => Array.from(new Set(monthOpts.map(quarterOf))), [monthOpts]);
  const weekOpts = useMemo(() => {
    const out: string[] = [];
    for (let d = mondayOf(dataset.generated); d >= mondayOf(dataset.period[0]) && out.length < 60; d = addDays(d, -7)) out.push(d);
    return out;
  }, [dataset]);
  // Seguimientos en vivo (22-dic-2026, pedido de BullsEye): se pregunta a
  // HubSpot cuáles de los contactos en «Hacer Seguimiento» lo tienen marcado
  // hoy; los demás (deducidos por actividad) quedan con `inf` y no salen en
  // Seguimientos, sin esperar a resincronizar. Si falla, queda el informe.
  const [liveFu, setLiveFu] = useState<Set<string> | null>(null);
  useEffect(() => {
    setLiveFu(null);
    if (dataset.source === "demo" || allowedParts) return;
    if (audience === "internal" && !clientId) return;
    const ids = dataset.client.contacts.filter((k) => k.st === "Hacer Seguimiento" && !k.inf).map((k) => String(k.id));
    if (!ids.length) return;
    let alive = true;
    fetch(audience === "internal" ? "/api/radar-abm/seguimientos" : "/api/portal/radar/seguimientos", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, ids }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && Array.isArray(j?.marked)) setLiveFu(new Set(j.marked.map(String))); })
      .catch(() => {});
    return () => { alive = false; };
  }, [dataset, audience, clientId, allowedParts]);
  const liveDataset = useMemo(() => {
    if (!liveFu) return dataset;
    const contacts = dataset.client.contacts.map((k) =>
      k.st === "Hacer Seguimiento" && !k.inf && !liveFu.has(String(k.id).replace(/@\d+$/, "")) ? { ...k, inf: 1 as const } : k);
    return { ...dataset, client: { ...dataset.client, contacts } };
  }, [dataset, liveFu]);
  const range = dateRange(gran, dateValue);
  const filtered = useMemo(
    () => filterDataset(liveDataset, { sdr, pais, ind, wl, ...(range ? { from: range.from, to: range.to } : {}) }),
    [liveDataset, sdr, pais, ind, wl, range?.from, range?.to] // eslint-disable-line react-hooks/exhaustive-deps
  );

  function changeGran(g: DateGran) {
    setGran(g);
    setDateValue(g === "quarter" ? quarterOpts[0] : g === "month" ? monthOpts[0] : g === "week" ? weekOpts[0] : g === "day" ? dataset.generated : "");
  }
  const M = useMemo(() => compute(filtered, config), [filtered, config]);
  // billingRef: al cambiar filtros se rearma con las marcas al día
  const secs = useMemo(() => render(M, dataset.mapping, { billing: billing ? billingRef.current : null, shots: shotsOn }), [M, dataset.mapping, billing, shotsOn]);

  const allParts = visibleParts(audience);
  const restricted = allowedParts ? allParts.filter((i) => allowedParts.includes(PART_SLUGS[i])) : allParts;
  const parts = restricted.length ? restricted : allParts;
  const pi = parts.includes(view) ? view : parts[0];
  const [, pt, allItems] = PARTS[pi];
  // Vista Feedback: solo las secciones del botón elegido
  const [fbTab, setFbTab] = useState<"form" | "resumen">(showcase ? "resumen" : "form");
  const isFeedback = PART_SLUGS[pi] === "feedback-manual";
  const items = useMemo(() => (isFeedback ? allItems.filter(([, id]) => FEEDBACK_TABS.find((t) => t.key === fbTab)!.ids.includes(id)) : allItems), [allItems, isFeedback, fbTab]);
  const pos = parts.indexOf(pi);
  const prev = pos > 0 ? parts[pos - 1] : null;
  const next = pos < parts.length - 1 ? parts[pos + 1] : null;

  // Al cambiar de vista: arriba, o a la sección elegida en "Ir a"
  useEffect(() => {
    const id = pendingJump.current;
    pendingJump.current = null;
    // Al abrir no se mueve nada (en móvil escondería el menú del portal)
    // (también con el doble efecto de React en desarrollo)
    if (shownView.current === null || shownView.current === pi) { shownView.current = pi; return; }
    shownView.current = pi;
    // En la app interna el scroll es del <main>, no de la ventana: se lleva
    // a la vista el inicio del informe en vez de window.scrollTo
    if (id) document.getElementById(id)?.scrollIntoView();
    else rootRef.current?.scrollIntoView({ block: "start" });
  }, [pi]);

  function toggleTheme() {
    const t = theme === "dark" ? "light" : "dark";
    setTheme(t);
    try { localStorage.setItem("radar-theme", t); } catch { /* sin almacenamiento */ }
  }

  // Desplegables dentro del HTML generado (data-ra-pick): muestran el panel
  // elegido de su tarjeta
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onPick = (e: Event) => {
      const sel = e.target as HTMLSelectElement;
      if (!sel.matches?.("select[data-ra-pick]")) return;
      sel.closest(".rcard")?.querySelectorAll<HTMLElement>("[data-ra-panel]").forEach((p) => { p.hidden = p.dataset.raPanel !== sel.value; });
    };
    // Funnel: clic en una etapa muestra (o esconde) la lista de sus empresas
    const onStage = (e: Event) => {
      // Tabla "Todas las industrias": clic en una fila elige esa industria
      const go = (e.target as HTMLElement).closest?.("[data-ra-goto]") as HTMLElement | null;
      if (go) {
        const sel = go.closest(".rcard")?.querySelector<HTMLSelectElement>("select[data-ra-pick]");
        if (sel) { sel.value = go.dataset.raGoto!; sel.dispatchEvent(new Event("change", { bubbles: true })); sel.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
        return;
      }
      const bar = (e.target as HTMLElement).closest?.("[data-ra-stage]") as HTMLElement | null;
      if (!bar) return;
      const card = bar.closest(".rcard");
      const id = bar.dataset.raStage;
      const open = !bar.classList.contains("sel");
      card?.querySelectorAll<HTMLElement>("[data-ra-stage]").forEach((b) => b.classList.toggle("sel", open && b === bar));
      let shown: HTMLElement | null = null;
      card?.querySelectorAll<HTMLElement>("[data-ra-stage-list]").forEach((p) => { p.hidden = !(open && p.dataset.raStageList === id); if (!p.hidden) shown = p; });
      (shown as HTMLElement | null)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    // Listas de empresas: orden por columna (clic en el encabezado) y filtros
    const onSort = (e: Event) => {
      const th = (e.target as HTMLElement).closest?.("th[data-ra-sort]") as HTMLElement | null;
      if (!th) return;
      const table = th.closest("table");
      const body = table?.tBodies[0];
      if (!table || !body) return;
      const i = Number(th.dataset.raSort), num = th.dataset.t === "n";
      const dir = th.dataset.dir === "asc" ? "desc" : th.dataset.dir === "desc" ? "asc" : num ? "desc" : "asc";
      table.querySelectorAll<HTMLElement>("th[data-ra-sort]").forEach((h) => { delete h.dataset.dir; });
      th.dataset.dir = dir;
      const val = (tr: HTMLTableRowElement) => { const td = tr.cells[i]; return td?.dataset.v ?? td?.textContent?.trim() ?? ""; };
      const rows = Array.from(body.rows).filter((r) => r.cells.length > 1);
      rows.sort((a, b) => {
        const x = val(a), y = val(b);
        const r = num ? (Number(x.replace(/\./g, "").replace(",", ".")) || 0) - (Number(y.replace(/\./g, "").replace(",", ".")) || 0)
          : !x ? 1 : !y ? -1 : x.localeCompare(y, "es");
        return dir === "asc" ? r : -r;
      });
      rows.forEach((r) => body.appendChild(r));
    };
    const onFilter = (e: Event) => {
      const el = e.target as HTMLElement;
      if (!el.matches?.("[data-ra-q], [data-ra-colf]")) return;
      const box = el.closest(".ra-sortlist");
      const body = box?.querySelector("table")?.tBodies[0];
      if (!box || !body) return;
      const qEl = box.querySelector<HTMLInputElement>("[data-ra-q]");
      const q = (qEl?.value ?? "").trim().toLowerCase();
      const qCols = (qEl?.dataset.raQ || "0").split(",").map(Number);
      const cols = Array.from(box.querySelectorAll<HTMLSelectElement>("[data-ra-colf]")).filter((s) => s.value);
      let n = 0;
      Array.from(body.rows).forEach((tr) => {
        const ok = (!q || qCols.some((c) => (tr.cells[c]?.textContent ?? "").toLowerCase().includes(q)))
          && cols.every((s) => (tr.cells[Number(s.dataset.raColf)]?.textContent ?? "").trim() === s.value);
        tr.hidden = !ok;
        if (ok) n++;
      });
      const count = box.querySelector<HTMLElement>("[data-ra-count]");
      if (count) count.textContent = q || cols.length ? `${n} ${count.dataset.raCount || "empresas"}` : "";
    };
    // Marca «Por facturar»: guarda y actualiza la celda y el contador
    const onBill = async (e: Event) => {
      const el = e.target as HTMLInputElement;
      if (!el.matches?.("input[data-ra-bill]")) return;
      const id = el.dataset.raBill!, value = el.checked;
      const cell = el.closest("td");
      el.disabled = true;
      try {
        const r = await fetch("/api/radar-abm/facturar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, value }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? "No se pudo guardar");
        billingRef.current[id] = j.mark;
        if (cell) { cell.innerHTML = billingCell(id, j.mark); cell.dataset.v = value ? "1" : "0"; }
        const box = cell?.closest(".ra-sortlist");
        const count = box?.querySelector<HTMLElement>("[data-ra-billcount]");
        if (count && box) count.textContent = String(box.querySelectorAll("input[data-ra-bill]:checked").length);
      } catch (err) {
        el.checked = !value;
        alert((err as Error).message);
      } finally {
        el.disabled = false;
      }
    };
    const onShots = (e: Event) => {
      const el = (e.target as HTMLElement).closest?.<HTMLElement>("[data-ra-shots]");
      if (el) setShotsFor({ id: el.dataset.raShots!, label: el.dataset.raShotlbl || "" });
    };
    root.addEventListener("click", onShots);
    root.addEventListener("change", onBill);
    root.addEventListener("change", onPick);
    root.addEventListener("click", onStage);
    root.addEventListener("click", onSort);
    root.addEventListener("input", onFilter);
    root.addEventListener("change", onFilter);
    return () => {
      root.removeEventListener("change", onBill);
      root.removeEventListener("click", onShots);
      root.removeEventListener("change", onPick); root.removeEventListener("click", onStage); root.removeEventListener("click", onSort);
      root.removeEventListener("input", onFilter); root.removeEventListener("change", onFilter);
    };
  }, []);

  // Tooltip de los gráficos (atributo data-tip del HTML generado)
  function onMove(e: React.MouseEvent) {
    const tip = tipRef.current;
    if (!tip) return;
    const t = (e.target as HTMLElement).closest?.("[data-tip]");
    if (!t || !rootRef.current?.contains(t)) { tip.style.opacity = "0"; return; }
    tip.textContent = t.getAttribute("data-tip");
    tip.style.opacity = "1";
    tip.style.left = Math.min(e.clientX + 14, window.innerWidth - 290) + "px";
    tip.style.top = e.clientY + 14 + "px";
  }

  const cl = dataset.client;
  // Bloques de la vista: secciones en HTML generado (juntas) y secciones que
  // arma React (wishlist, ICP, feedback), en el orden de PARTS
  const blocks = useMemo(() => {
    const out: ({ html: string } | { react: string; no: number | string; title: string })[] = [];
    for (const [no, id, title] of items) {
      if (REACT_SECTIONS.has(id)) { out.push({ react: id, no, title }); continue; }
      const h = sec(no, id, title, LEADS[id] || "", secs[id] || "");
      const last = out[out.length - 1];
      if (last && "html" in last) last.html += h; else out.push({ html: h });
    }
    return out;
  }, [items, secs]);
  const reactSection = (id: string) => {
    if (reactOverrides && id in reactOverrides) return reactOverrides[id];
    if (id === "wishlist") {
      if (audience === "internal" && !clientId) return <div className="ra-plain-card text-sm text-gray-600">Elige un cliente para ver su wishlist.</div>;
      return <div className="ra-plain-card"><WishlistWorkspace key={clientId ?? "portal"} operatorClientId={audience === "internal" ? clientId ?? undefined : undefined} /></div>;
    }
    if (id === "icp-vigente") return <IcpPanel audience={audience} clientId={clientId} />;
    if (id === "feedback-form") return <FeedbackPanel audience={audience} clientId={clientId} />;
    if (id === "kam-insights") return <KamInsights clientId={clientId} />;
    if (id === "senales") return dataset.source === "demo" ? <div dangerouslySetInnerHTML={{ __html: secs.senales || "" }} /> : <InterestSignals audience={audience} clientId={clientId} posHtml={secs["senales-pos"] || ""} indHtml={secs["senales-ind"] || ""} />;
    if (id === "objeciones") return dataset.source === "demo" ? <div className="ra-plain-card text-sm">Sin llamadas en los datos demo.</div> : <Objections audience={audience} clientId={clientId} />;
    if (id === "voz-llamadas") return dataset.source === "demo" ? <div className="ra-plain-card text-sm">Sin llamadas en los datos demo.</div> : <MarketVoice audience={audience} clientId={clientId} />;
    if (id === "peitho") return <PeithoPanel audience={audience} clientId={clientId} clientName={dataset.client.name} />;
    return null;
  };

  return (
    <div className="ra-root" data-theme={theme} ref={rootRef} onMouseMove={onMove} onMouseLeave={() => tipRef.current && (tipRef.current.style.opacity = "0")}>
      <header className="ra-top">
        <div className="ra-top-row">
          <div style={{ minWidth: 0 }}>
            <h1>{pt}</h1>
            <p className="ra-sub">
              {cl.name} · {N(sdr || pais || ind || wl ? M.C.length : cl.universe)} empresas objetivo · {range ? range.label : periodLabel(dataset)} · corte {dmy(dataset.generated)}
            </p>
          </div>
          <div className="ra-actions">
            {showcase ? (
              <span className="ra-sync">Datos de ejemplo</span>
            ) : dataset.source === "demo" ? (
              <span className="ra-demo">Datos demo</span>
            ) : dataset.syncedAt ? (
              <span className="ra-sync" title="Última sincronización con HubSpot">
                HubSpot · {new Date(dataset.syncedAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}
              </span>
            ) : null}
            {actions}
            <button className="ra-btn" onClick={toggleTheme} aria-label="Cambiar tema">
              {theme === "dark" ? <IconSun size={15} /> : <IconMoon size={15} />} {theme === "dark" ? "Claro" : "Oscuro"}
            </button>
          </div>
        </div>
        <div className="ra-filters">
          {countries.length > 1 && (
            <>
              <label htmlFor="ra-pais">País</label>
              <select id="ra-pais" className={`ra-select${pais ? " act" : ""}`} value={pais} onChange={(e) => setPais(e.target.value)}>
                <option value="">Todos</option>
                {countries.map((s) => <option key={s}>{s}</option>)}
              </select>
            </>
          )}
          {industries.length > 1 && (
            <>
              <label htmlFor="ra-ind">Industria</label>
              <select id="ra-ind" className={`ra-select${ind ? " act" : ""}`} value={ind} onChange={(e) => setInd(e.target.value)}>
                <option value="">Todas</option>
                {industries.map((s) => <option key={s}>{s}</option>)}
              </select>
            </>
          )}
          {wishlists.length > 0 && (
            <>
              <label htmlFor="ra-wl">Wishlist</label>
              <select id="ra-wl" className={`ra-select${wl ? " act" : ""}`} value={wl} onChange={(e) => setWl(e.target.value)}>
                <option value="">Todas las empresas</option>
                {wishlists.map((s) => <option key={s} value={s}>{s === NO_WL ? s : `En wishlist: ${s}`}</option>)}
              </select>
            </>
          )}
          <label htmlFor="ra-gran">Fechas</label>
          <select id="ra-gran" className={`ra-select${gran ? " act" : ""}`} value={gran} onChange={(e) => changeGran(e.target.value as DateGran)}>
            <option value="">Todo el período</option>
            <option value="quarter">Trimestre</option>
            <option value="month">Mes</option>
            <option value="week">Semana</option>
            <option value="day">Día</option>
          </select>
          {gran === "quarter" && (
            <select aria-label="Trimestre" className="ra-select act" value={dateValue} onChange={(e) => setDateValue(e.target.value)}>
              {quarterOpts.map((q) => <option key={q} value={q}>{quarterLabel(q)}</option>)}
            </select>
          )}
          {gran === "month" && (
            <select aria-label="Mes" className="ra-select act" value={dateValue} onChange={(e) => setDateValue(e.target.value)}>
              {monthOpts.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
          )}
          {gran === "week" && (
            <select aria-label="Semana" className="ra-select act" value={dateValue} onChange={(e) => setDateValue(e.target.value)}>
              {weekOpts.map((w) => <option key={w} value={w}>{`${dmy(w).slice(0, 5)} – ${dmy(addDays(w, 6))}`}</option>)}
            </select>
          )}
          {gran === "day" && (
            <input type="date" aria-label="Día" className="ra-select ra-date act" value={dateValue} min={dataset.period[0]} max={dataset.generated}
              onChange={(e) => e.target.value && setDateValue(e.target.value)} />
          )}
        </div>
        {pi === 0 && dataset.source === "demo" && !showcase && (
          <div className="simnote">
            <IconAlertTriangle size={16} style={{ flex: "none", marginTop: 1 }} />
            <span><b>Beta con datos simulados.</b> Sirven para validar métricas, lógica y formato antes de conectar HubSpot. No presentar estas cifras a clientes.</span>
          </div>
        )}
        {(sdr || pais || ind || wl) && (
          <div className="ra-banner info">
            Filtro activo ({[sdr && `SDR: ${sdr}`, pais && `País: ${pais}`, ind && `Industria: ${ind}`, wl && `Wishlist: ${wl}`].filter(Boolean).join(" · ")}): el universo y todas las tasas se calculan solo sobre esas empresas.{dataset.client.meetingsTotal && (ind || wl) ? " Reuniones muestra el total de la planilla (no se filtra por industria ni wishlist)." : ""}
          </div>
        )}
        {range && (
          <div className="ra-banner info">
            Fechas: {range.label}. Reuniones (por fecha de la reunión, como el Excel de metas), actividades y negocios se cuentan solo dentro de ese rango; el status de empresas y contactos es el actual.
            {dataset.source === "demo" && " En datos demo las actividades por contacto no tienen fecha y no se recortan."}
          </div>
        )}
      </header>

      {isFeedback && (
        <div className="ra-tabs" role="tablist">
          {FEEDBACK_TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={fbTab === t.key} className={`ra-btn${fbTab === t.key ? " pri" : ""}`} onClick={() => setFbTab(t.key)}>{t.label}</button>
          ))}
        </div>
      )}
      {PART_SLUGS[pi] === "tablas-maestras" ? <MasterTables M={M} numbers={items.map((x) => x[0])} /> : blocks.map((b, i) => "html" in b
        ? <div key={i} dangerouslySetInnerHTML={{ __html: b.html }} />
        : (
          <section key={i} className="s" id={b.react}>
            <div className="s-h"><span className="no">§{b.no}</span><h3>{b.title}</h3></div>
            {LEADS[b.react] && <p className="lead">{LEADS[b.react]}</p>}
            {/* Las secciones de Voz del mercado usan el HTML del informe (tablas, barras): sin .ra-plain para heredar sus estilos */}
            <div className={NATIVE_REACT.has(b.react) ? "body" : "body ra-plain"}>{reactSection(b.react)}</div>
          </section>
        ))}

      <div className="ra-pager">
        {prev != null ? (
          <button className="ra-btn" onClick={() => onView(prev)}><IconArrowLeft size={15} /> {PARTS[prev][1]}</button>
        ) : <span />}
        {next != null && (
          <button className="ra-btn" onClick={() => onView(next)}>{PARTS[next][1]} <IconArrowRight size={15} /></button>
        )}
      </div>
      <div className="ra-tip" ref={tipRef} role="tooltip" style={{ opacity: 0 }} />
      {shotsFor && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShotsFor(null)}>
          <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-5 text-gray-800 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">Pantallazos de la reunión</h3>
                <p className="text-xs text-gray-500">{shotsFor.label}</p>
              </div>
              <button className="text-sm text-gray-500 hover:text-gray-800" onClick={() => setShotsFor(null)}>Cerrar</button>
            </div>
            <MeetingShots mode={{ kind: "team", meetingId: shotsFor.id }} onChange={(n) => {
              // Actualiza el botón de la tabla sin rearmar el informe
              rootRef.current?.querySelectorAll<HTMLElement>(`[data-ra-shots="${CSS.escape(shotsFor.id)}"]`).forEach((b) => {
                b.textContent = `📎 ${n || "Subir"}`;
                const td = b.closest("td"); if (td) td.dataset.v = String(n);
              });
            }} />
            <p className="mt-3 text-xs text-gray-400">Lo que la IA lee de cada pantallazo se suma al feedback de la reunión (Resumen del feedback e Insights KAM) al volver a abrir el informe.</p>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
