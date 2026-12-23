"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, useEffect } from "react";
import { IconUserPlus, IconGauge,
  IconMail,
  IconLayoutDashboard,
  IconPhone,
  IconHeadset,
  IconBrain,
  IconSettings,
  IconBuilding,
  IconChevronDown,
  IconCheck,
  IconPlus,
  IconAdjustments,
  IconLoader2,
  IconMessageStar,
  IconChartBar,
  IconFileText,
  IconLogout,
  IconUsersGroup,
  IconSchool,
  IconActivityHeartbeat,
  IconSparkles,
  IconLayoutSidebarLeftCollapse,
  IconTarget,
  IconMessageReply,
  IconRoad,
  IconCalendarPlus,
  IconReceipt,
  IconContract,
  IconRobot,
  IconLock,
  IconPresentation,
  IconStar,
  IconStarFilled,
  IconSend,
  IconBriefcase,
  IconChevronRight,
} from "@tabler/icons-react";
import { useClient, ALL_CLIENTS } from "@/lib/clientContext";
import { isDemoRoute } from "@/lib/demoMode/routes";
import { useGeneration } from "@/lib/generationContext";
import { supabaseBrowser } from "@/lib/supabase/client";

// gate: el ítem solo se muestra si /api/finanzas/reuniones?check=1 (finanzas)
// o /api/sdr-ia?check=1 (laboratorio privado) lo permite
type Gate = "finanzas" | "sdrIa" | "operaciones" | "misNumeros" | "contratos" | "envioClientes" | "gestionComercial";
type Item = { href: string; label: string; icon: any; disabled?: boolean; also?: string[]; gate?: Gate; beta?: boolean };
type Section = { label: string; items: Item[] };

const SECTIONS: Section[] = [
  {
    label: "Prospección",
    items: [
      // Fusión (nov-2026): Dashboard, Empresas, Contactos y Búsqueda manual
      // viven como pestañas dentro del Centro de prospección; sus rutas
      // siguen funcionando y marcan este ítem como activo.
      { href: "/centro-prospeccion", label: "Centro de prospección", icon: IconTarget,
        also: ["/dashboard", "/empresas", "/contactos", "/busqueda-manual"] },
    ]
  },
  {
    label: "Outreach",
    items: [
      { href: "/campanas",          label: "Campañas",          icon: IconMail  },
      { href: "/campana-hibrida",   label: "Campaña Híbrida",   icon: IconFileText },
      { href: "/entrenar-modelo",   label: "Entrenar modelo",   icon: IconBrain },
    ]
  },
  {
    label: "SDR",
    items: [
      { href: "/sdr/dashboard", label: "Dashboard SDR",       icon: IconLayoutDashboard },
      // «Mis números» del Tablero de Operaciones: solo SDR (quien ve el tablero lo abre desde ahí)
      { href: "/operaciones/sdr", label: "Mis números",        icon: IconGauge, gate: "misNumeros" },
      { href: "/sdr/formulario-reunion", label: "Formulario de reuniones", icon: IconCalendarPlus },
      { href: "/sdr/asignacion", label: "Asignación de cuentas", icon: IconUserPlus },
      { href: "/telefonos",     label: "Teléfonos",           icon: IconPhone },
      { href: "/llamadas",      label: "Llamadas",            icon: IconHeadset },
      { href: "/sdr/entrenamiento", label: "Entrenamiento cliente", icon: IconSchool },
      { href: "/sdr/onboarding", label: "Onboarding SDR", icon: IconRoad },
    ]
  },
  {
    // Cartera de Consuelo: ella, Ingri, Cote, Jaime y Colomba (lib/gestionComercial/access.ts)
    label: "Comercial",
    items: [
      { href: "/gestion-comercial", label: "Gestión Comercial", icon: IconBriefcase, gate: "gestionComercial" },
    ]
  },
  {
    label: "Oportunidades",
    items: [
      // Vuelve al menú (24-nov-2026, pedido de BullsEye): total de reuniones
      // de todos los clientes sin entrar a Pulso ABM de un cliente
      { href: "/oportunidades/reuniones",              label: "Reuniones",         icon: IconCalendarPlus },
      // KAM: pega la reunión del SDR y la IA la complementa (solo personas de canSeeFinanzas)
      { href: "/oportunidades/resumen-reunion",        label: "Resumen de reunión", icon: IconSparkles, gate: "finanzas" },
      // Reuniones agendadas que se informan al cliente: Ingri y Robin (lib/envioClientes/access.ts)
      { href: "/oportunidades/envio-clientes",         label: "Envío a clientes",  icon: IconSend, gate: "envioClientes" },
      { href: "/oportunidades/feedback",               label: "Feedback manual",   icon: IconMessageStar },
      { href: "/oportunidades/resumen-feedback",       label: "Resumen Feedback",  icon: IconChartBar },
      { href: "/oportunidades/peitho",                 label: "Peitho",            icon: IconSparkles },
      { href: "/oportunidades/configuracion-feedback", label: "Config. feedback",  icon: IconSettings },
    ]
  },
  {
    label: "Análisis",
    items: [
      // Tablero de Operaciones: Ingri, líderes de célula y KAM (lib/operaciones/access.ts)
      { href: "/operaciones",         label: "Operaciones",         icon: IconGauge, gate: "operaciones" },
      { href: "/analisis/sdr",        label: "Análisis SDR",        icon: IconChartBar },
      { href: "/analisis/salud-numeros", label: "Salud de números", icon: IconPhone },
      { href: "/analisis/respuestas-lemlist", label: "Respuestas Lemlist", icon: IconMessageReply },
      { href: "/analisis/celulas-sdr", label: "Células SDR",        icon: IconUsersGroup },
      { href: "/analisis/radar-abm",  label: "Pulso ABM",           icon: IconActivityHeartbeat },
      { href: "/analisis/clientes",   label: "Análisis Clientes",   icon: IconBuilding }
    ]
  },
  {
    label: "Sistema",
    items: [
      { href: "/clientes",                label: "Clientes",         icon: IconBuilding },
      { href: "/configuracion/cliente",   label: "Config. cliente",  icon: IconAdjustments },
      { href: "/configuracion/contexto",  label: "Contexto IA",      icon: IconFileText },
      { href: "/configuracion/icp",       label: "ICP",              icon: IconSettings },
      { href: "/admin/uso-ia",            label: "Uso de IA",        icon: IconChartBar },
      // Solo Colomba, Cote, Ingri, Robin y las líderes (lib/finanzas/access.ts)
      { href: "/admin/reuniones-facturacion", label: "Reuniones a facturar", icon: IconReceipt, gate: "finanzas" },
      // Contratos (BETA): equipo interno con el módulo encendido (lib/contratos/access.ts)
      { href: "/contratos", label: "Contratos", icon: IconContract, gate: "contratos", beta: true },
    ]
  },
  {
    // Laboratorio privado (lib/sdrIa/access.ts): la sección solo aparece si tiene ítems visibles
    label: "Laboratorio",
    items: [
      { href: "/laboratorio/sdr-ia", label: "SDR IA", icon: IconRobot, gate: "sdrIa" },
    ]
  },
  {
    label: "ACTI",
    items: [
      { href: "/acti-equipo",             label: "Red de Negocios",  icon: IconUsersGroup },
    ]
  }
];

// Menú del Modo Demo: solo las pantallas con datos de ejemplo, en el orden del recorrido
const DEMO_SECTIONS: Section[] = [
  { label: "SDR", items: [{ href: "/sdr/dashboard", label: "Dashboard SDR", icon: IconLayoutDashboard }] },
  { label: "Análisis", items: [
    { href: "/analisis/radar-abm", label: "Pulso ABM", icon: IconActivityHeartbeat },
    { href: "/analisis/sdr", label: "Análisis SDR", icon: IconChartBar },
  ] },
  { label: "Oportunidades", items: [{ href: "/oportunidades/peitho", label: "Peitho", icon: IconSparkles }] },
];

// Interruptor «Demo» (arriba de Prospección): enciende la app con datos de
// ejemplo de un cliente ficticio, sin abrir el selector de clientes.
function DemoSwitch() {
  const { demoMode, setDemoMode } = useClient();
  const router = useRouter();
  const pathname = usePathname();
  function toggle() {
    const on = !demoMode;
    setDemoMode(on);
    if (on && !isDemoRoute(pathname)) router.push("/sdr/dashboard");
  }
  return (
    <div className="px-3 mb-4">
      <button
        type="button"
        role="switch"
        aria-checked={demoMode}
        onClick={toggle}
        title={demoMode ? "Apagar el Modo Demo y volver a los clientes" : "Mostrar la app con datos de ejemplo"}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[12px] font-medium transition hover:bg-white/10"
        style={{
          background: demoMode ? "rgba(98,224,216,0.15)" : "transparent",
          border: `1px solid ${demoMode ? "rgba(98,224,216,0.45)" : "rgba(255,255,255,0.12)"}`,
          color: demoMode ? "#62E0D8" : "rgba(255,255,255,0.75)",
        }}
      >
        <span className="flex items-center gap-2">
          <IconPresentation size={15} stroke={1.6} /> Demo
        </span>
        <span
          aria-hidden
          className="relative inline-block w-8 h-[18px] rounded-full transition"
          style={{ background: demoMode ? "#62E0D8" : "rgba(255,255,255,0.2)" }}
        >
          <span
            className="absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all"
            style={{ left: demoMode ? 16 : 2 }}
          />
        </span>
      </button>
    </div>
  );
}

function ClientSelector() {
  const { clients, currentClient, setCurrentClient, loading, activeIds, activeReady, demoMode } = useClient();
  // Solo clientes activos en la Maestra (pedido de BullsEye 27-nov-2026: la
  // lista completa es muy larga). Si la Maestra no se puede leer, todos.
  const [open, setOpen]   = useState(false);
  const [query, setQuery] = useState("");
  const ref      = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  function toggleOpen() {
    setOpen((v) => {
      if (!v) setTimeout(() => inputRef.current?.focus(), 50);
      else setQuery("");
      return !v;
    });
  }

  const visible = activeIds ? clients.filter((c) => activeIds.has(c.id)) : clients;
  const filtered = query.trim()
    ? visible.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
    : visible;

  // Modo Demo: el selector queda fijo en «Demo» (no se puede abrir la lista de clientes)
  if (demoMode) {
    return (
      <div className="px-3 mb-3">
        <div
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm"
          style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.9)" }}
          title="Apaga el Modo Demo para elegir un cliente"
        >
          <div className="flex items-center gap-2 min-w-0">
            <IconBuilding size={14} className="shrink-0" style={{ color: "#62E0D8" }} />
            <span className="truncate text-[12px]">Demo</span>
          </div>
          <IconLock size={13} className="shrink-0" style={{ opacity: 0.5 }} />
        </div>
      </div>
    );
  }

  return (
    <div ref={ref} className="relative px-3 mb-3">
      <button
        onClick={toggleOpen}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition"
        style={{ background: "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.9)" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <IconBuilding size={14} className="shrink-0" style={{ color: "#62E0D8" }} />
          <span className="truncate text-[12px]">
            {loading ? "Cargando..." : (currentClient?.name ?? "Seleccionar cliente")}
          </span>
        </div>
        <IconChevronDown
          size={13}
          className="shrink-0 transition-transform"
          style={{ opacity: 0.5, transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
        />
      </button>

      {open && (
        <div
          className="absolute left-3 right-3 top-full mt-1 rounded-lg py-1 z-50"
          style={{
            background: "#160e3a",
            border: "1px solid rgba(255,255,255,0.1)",
            boxShadow: "0 8px 24px rgba(0,0,0,0.4)"
          }}
        >
          {/* Buscador */}
          <div className="px-2 pt-1 pb-1">
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar cliente…"
              className="w-full rounded-md px-2.5 py-1.5 text-[12px] outline-none"
              style={{
                background: "rgba(255,255,255,0.08)",
                color: "rgba(255,255,255,0.9)",
                border: "1px solid rgba(255,255,255,0.12)"
              }}
            />
          </div>

          <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }} className="mt-1">
            {/* Opción "Todos los clientes" */}
            {!query.trim() && (
              <button
                onClick={() => { setCurrentClient(ALL_CLIENTS); setOpen(false); setQuery(""); }}
                className="w-full flex items-center justify-between px-3 py-2 text-[12px] text-left transition hover:bg-white/10"
                style={{ color: currentClient?.id === ALL_CLIENTS.id ? "#62E0D8" : "rgba(255,255,255,0.6)" }}
              >
                <span className="flex items-center gap-1.5">
                  <span style={{ fontSize: 10, opacity: 0.7 }}>◈</span> Todos los clientes
                </span>
                {currentClient?.id === ALL_CLIENTS.id && <IconCheck size={13} className="shrink-0" />}
              </button>
            )}
            {!activeReady ? (
              <p className="px-3 py-2 text-[11px]" style={{ color: "rgba(255,255,255,0.35)" }}>Cargando clientes activos…</p>
            ) : filtered.length === 0 ? (
              <p className="px-3 py-2 text-[11px]" style={{ color: "rgba(255,255,255,0.35)" }}>
                {clients.length === 0 ? "Sin clientes aún" : "Sin resultados"}
              </p>
            ) : (
              filtered.map((c) => {
                const active = currentClient?.id === c.id;
                return (
                  <button
                    key={c.id}
                    onClick={() => { setCurrentClient(c); setOpen(false); setQuery(""); }}
                    className="w-full flex items-center justify-between px-3 py-2 text-[12px] text-left transition hover:bg-white/10"
                    style={{ color: active ? "#62E0D8" : "rgba(255,255,255,0.8)" }}
                  >
                    <span className="truncate">{c.name}</span>
                    {active && <IconCheck size={13} className="shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="mt-1 pt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
            <Link
              href="/clientes"
              onClick={() => { setOpen(false); setQuery(""); }}
              className="flex items-center gap-1.5 px-3 py-2 text-[11px] transition hover:bg-white/10"
              style={{ color: "rgba(255,255,255,0.4)" }}
            >
              <IconPlus size={12} />
              Gestionar clientes
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Sidebar({ onCollapse }: { onCollapse: () => void }) {
  const pathname = usePathname();
  const { demoMode } = useClient();
  const sections = demoMode ? DEMO_SECTIONS : SECTIONS;
  const { isGenerating, genProgress, contacts } = useGeneration();
  const [gates, setGates] = useState<Record<Gate, boolean>>({ finanzas: false, sdrIa: false, operaciones: false, misNumeros: false, contratos: false, envioClientes: false, gestionComercial: false });
  useEffect(() => {
    const check = (gate: Gate, url: string, ok: (j: any) => boolean = (j) => !!j?.allowed) =>
      fetch(url).then((r) => (r.ok ? r.json() : null)).then((j) => setGates((g) => ({ ...g, [gate]: ok(j) }))).catch(() => {});
    check("finanzas", "/api/finanzas/reuniones?check=1");
    check("operaciones", "/api/operaciones?check=1");
    check("misNumeros", "/api/operaciones/sdr?check=1", (j) => !!j?.allowed && !j?.all);
    check("sdrIa", "/api/sdr-ia?check=1");
    check("contratos", "/api/contratos?check=1");
    check("gestionComercial", "/api/gestion-comercial?check=1");
    check("envioClientes", "/api/oportunidades/envio-clientes?check=1");
  }, []);
  const visible = (item: Item) => !item.gate || gates[item.gate];

  // Favoritos y secciones plegadas (pedido de Ingri, 16-dic-2026). Se guardan
  // por usuario en /api/menu-prefs (cualquier computador) y en localStorage
  // para que el menú abra al instante.
  const [favorites, setFavorites] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const prefsLoaded = useRef(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("be_menu_prefs");
      if (raw) {
        const p = JSON.parse(raw);
        if (Array.isArray(p?.favorites)) setFavorites(p.favorites);
        if (p?.collapsed && typeof p.collapsed === "object") setCollapsed(p.collapsed);
      }
    } catch {}
    fetch("/api/menu-prefs")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.prefs) {
          setFavorites(j.prefs.favorites ?? []);
          setCollapsed(j.prefs.collapsed ?? {});
          try { localStorage.setItem("be_menu_prefs", JSON.stringify(j.prefs)); } catch {}
        }
      })
      .catch(() => {})
      .finally(() => { prefsLoaded.current = true; });
  }, []);
  function savePrefs(next: { favorites: string[]; collapsed: Record<string, boolean> }) {
    try { localStorage.setItem("be_menu_prefs", JSON.stringify(next)); } catch {}
    fetch("/api/menu-prefs", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => {});
  }
  function toggleFavorite(href: string) {
    const next = favorites.includes(href) ? favorites.filter((h) => h !== href) : [...favorites, href];
    setFavorites(next);
    savePrefs({ favorites: next, collapsed });
  }
  const isActive = (item: Item) => !!(pathname?.startsWith(item.href) || item.also?.some((p) => pathname?.startsWith(p)));
  // Sin elección guardada: con favoritos, las secciones parten plegadas salvo
  // la de la página abierta; sin favoritos, todas abiertas.
  // En Modo Demo todas las secciones van abiertas y sin favoritos: solo se
  // muestran las pantallas del Demo.
  const isOpen = (section: Section) =>
    demoMode ? true : section.label in collapsed ? !collapsed[section.label] : favorites.length === 0 || section.items.some(isActive);
  function toggleSection(section: Section) {
    if (demoMode) return;
    const next = { ...collapsed, [section.label]: isOpen(section) };
    setCollapsed(next);
    savePrefs({ favorites, collapsed: next });
  }
  const shownSections = sections.filter((section) => section.items.some(visible));
  function setAll(open: boolean) {
    const next: Record<string, boolean> = {};
    for (const s of shownSections) next[s.label] = !open;
    setCollapsed(next);
    savePrefs({ favorites, collapsed: next });
  }
  const allItems = SECTIONS.flatMap((s) => s.items);
  const favItems = (demoMode ? [] : favorites)
    .map((h) => allItems.find((i) => i.href === h))
    .filter((i): i is Item => !!i && !i.disabled && visible(i));

  function renderItem(item: Item, key: string) {
    const Icon = item.icon;
    if (item.disabled) {
      return (
        <div key={key} className="sb-item opacity-40 cursor-not-allowed" title="Próximamente">
          <Icon size={16} stroke={1.5} />
          <span>{item.label}</span>
        </div>
      );
    }
    const fav = favorites.includes(item.href);
    if (demoMode) {
      return (
        <Link key={key} href={item.href} className="sb-item" data-active={isActive(item) || undefined}>
          <Icon size={16} stroke={1.5} className="shrink-0" />
          <span className="flex-1 min-w-0 truncate">{item.label}</span>
        </Link>
      );
    }
    return (
      <Link key={key} href={item.href} className="sb-item group" data-active={isActive(item) || undefined}>
        <Icon size={16} stroke={1.5} className="shrink-0" />
        <span className="flex-1 min-w-0 truncate">{item.label}</span>
        {item.beta && <span className="shrink-0 px-1.5 rounded text-[9px] font-semibold uppercase tracking-wide bg-[#9B4FC0]/30 text-white">Beta</span>}
        <button
          type="button"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleFavorite(item.href); }}
          title={fav ? "Quitar de favoritos" : "Agregar a favoritos"}
          aria-label={fav ? "Quitar de favoritos" : "Agregar a favoritos"}
          className={`shrink-0 p-0.5 rounded transition hover:bg-white/10 ${fav ? "opacity-100" : "opacity-0 group-hover:opacity-60 focus:opacity-60"}`}
          style={{ color: fav ? "#62E0D8" : "rgba(255,255,255,0.8)" }}
        >
          {fav ? <IconStarFilled size={13} /> : <IconStar size={13} stroke={1.5} />}
        </button>
      </Link>
    );
  }

  async function handleLogout() {
    await supabaseBrowser().auth.signOut();
    // Navegación completa: limpia cualquier estado en memoria (clientes,
    // generación en curso, etc.) que haya quedado de la sesión anterior.
    window.location.href = "/login";
  }

  return (
    <aside
      className="w-[230px] shrink-0 h-screen overflow-y-auto text-white px-3 py-5 sticky top-0 flex flex-col"
      style={{ background: "#251762" }}
    >
      {/* Logo + ocultar menú */}
      <div className="px-3 mb-5 flex items-start justify-between gap-2">
        <div>
          <img src="/brand/bullseye-logo-white.png" alt="BullsEye" className="h-[30px] w-auto" />
          <div className="text-[10px] mt-1.5" style={{ color: "rgba(255,255,255,0.4)" }}>
            B2B ABM Platform
          </div>
        </div>
        <button
          onClick={onCollapse}
          title="Ocultar menú"
          aria-label="Ocultar menú"
          className="p-1 rounded-md transition hover:bg-white/10 shrink-0"
          style={{ color: "rgba(255,255,255,0.5)" }}
        >
          <IconLayoutSidebarLeftCollapse size={18} stroke={1.5} />
        </button>
      </div>

      {/* Selector de cliente */}
      <ClientSelector />

      {/* Interruptor Demo (arriba de Prospección) */}
      <DemoSwitch />

      {/* Navegación */}
      <nav className="flex-1">
        {/* Favoritos */}
        {favItems.length > 0 && (
          <div>
            <div className="sb-section-label flex items-center gap-1.5">
              <IconStarFilled size={10} style={{ color: "#62E0D8" }} />
              Favoritos
            </div>
            {favItems.map((item) => renderItem(item, "fav:" + item.href))}
          </div>
        )}

        {!demoMode && (
          <div className="flex items-center justify-end gap-2 px-3 mt-3 -mb-2 text-[10px]" style={{ color: "rgba(255,255,255,0.45)" }}>
            <button type="button" onClick={() => setAll(true)} className="hover:text-white transition">Expandir todo</button>
            <span>·</span>
            <button type="button" onClick={() => setAll(false)} className="hover:text-white transition">Contraer todo</button>
          </div>
        )}

        {shownSections.map((section) => {
          const open = isOpen(section);
          return (
            <div key={section.label}>
              <button
                type="button"
                onClick={() => toggleSection(section)}
                className="sb-section-label w-[calc(100%-0px)] flex items-center gap-1 text-left hover:text-white transition"
                aria-expanded={open}
              >
                <IconChevronRight size={11} className="shrink-0 transition-transform" style={{ transform: open ? "rotate(90deg)" : "none" }} />
                <span className="flex-1">{section.label}</span>
                {!open && section.items.some((i) => visible(i) && isActive(i)) && (
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#62E0D8" }} />
                )}
              </button>
              {open && section.items.filter(visible).map((item) => renderItem(item, item.href))}
            </div>
          );
        })}
        {!demoMode && favItems.length === 0 && (
          <div className="px-3 mt-4 text-[10px] leading-snug" style={{ color: "rgba(255,255,255,0.4)" }}>
            Pasa el mouse sobre una opción y toca la ★ para dejarla en Favoritos.
          </div>
        )}
      </nav>

      {/* Indicador flotante de generación en progreso */}
      {isGenerating && (
        <div className="px-3 pb-2">
          <Link
            href="/campanas/subir"
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-[12px] font-medium transition hover:opacity-90"
            style={{
              background: "rgba(98,224,216,0.15)",
              color: "#62E0D8",
              border: "1px solid rgba(98,224,216,0.25)",
            }}
          >
            <IconLoader2 size={13} className="animate-spin shrink-0" />
            <span className="truncate">
              Generando mensajes… {genProgress}/{contacts.length}
            </span>
          </Link>
        </div>
      )}

      {/* Cerrar sesión */}
      <div className="px-3 pt-2 mt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[12px] transition hover:bg-white/10"
          style={{ color: "rgba(255,255,255,0.6)" }}
        >
          <IconLogout size={15} stroke={1.5} />
          Cerrar sesión
        </button>
      </div>
    </aside>
  );
}
