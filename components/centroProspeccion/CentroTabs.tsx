"use client";

import dynamic from "next/dynamic";
import { IconLoader2 } from "@tabler/icons-react";

// Fusión del Centro de prospección con el motor de prospección (nov-2026):
// las pantallas de Dashboard, Empresas, Contactos y Búsqueda manual se
// muestran como pestañas dentro del Centro, reutilizando sus componentes tal
// cual (mismas APIs, mismo selector de cliente del menú lateral). Sus rutas
// propias (/dashboard, /empresas, /contactos, /busqueda-manual) siguen vivas.

// Reordenado en dic-2026 (pedido de BullsEye): 5 pestañas de trabajo +
// Administración. Las claves anteriores siguen sirviendo en ?tab= (links de
// los correos): dashboard → Inicio, busqueda / receptivos → Contactos, base → Administración.
export type CentroTab = "inicio" | "centro" | "empresas" | "contactos" | "calidad" | "admin";
type LegacyTab = "dashboard" | "busqueda" | "receptivos" | "base";
export type ContactosSub = "ia" | "busqueda" | "receptivos";

export const CENTRO_TABS: { key: CentroTab; label: string; hint: string }[] = [
  { key: "inicio", label: "Inicio", hint: "Tablero de la semana: metas por prospectora, combustible por cliente y lo que está esperando" },
  { key: "centro", label: "Plan y solicitudes", hint: "Plan semanal, clientes, cuentas aprobadas y solicitudes de investigación" },
  { key: "empresas", label: "Empresas", hint: "Recomendadas por IA, propuestas, aprobadas por el cliente y lotes" },
  { key: "contactos", label: "Contactos", hint: "Contactos sugeridos (primero nuestra base), búsqueda manual y contactos que ya mostraron interés" },
  { key: "calidad", label: "Calidad", hint: "Contactos cargados a HubSpot por cliente y por prospectora: calce ICP, teléfonos, calidad y probabilidad de agendamiento" },
  { key: "admin", label: "Administración", hint: "Base de contactos, comparación 2025 vs 2026 y mantenimiento" },
];

const LEGACY: Record<LegacyTab, { tab: CentroTab; sub?: ContactosSub }> = {
  dashboard: { tab: "inicio" }, busqueda: { tab: "contactos", sub: "busqueda" }, receptivos: { tab: "contactos", sub: "receptivos" }, base: { tab: "admin" },
};
export function resolveCentroTab(v: string | null): { tab: CentroTab; sub?: ContactosSub } | null {
  if (!v) return null;
  if (CENTRO_TABS.some((t) => t.key === v)) return { tab: v as CentroTab };
  return LEGACY[v as LegacyTab] ?? null;
}
export const isCentroTab = (v: string | null): v is CentroTab => !!v && CENTRO_TABS.some((t) => t.key === v);

const loading = () => (
  <div className="card flex items-center gap-2 text-sm text-ink-muted">
    <IconLoader2 size={16} className="animate-spin" /> Cargando…
  </div>
);

const EmpresasPage = dynamic(() => import("@/app/empresas/page"), { ssr: false, loading });
const ContactosPage = dynamic(() => import("@/app/contactos/page"), { ssr: false, loading });
const BusquedaManualPage = dynamic(() => import("@/app/busqueda-manual/page"), { ssr: false, loading });
const DashboardPage = dynamic(() => import("@/app/dashboard/page"), { ssr: false, loading });
const CentroInicio = dynamic(() => import("@/components/centroProspeccion/CentroInicio"), { ssr: false, loading });
const ReceptivosPanel = dynamic(() => import("@/components/centroProspeccion/ReceptivosPanel"), { ssr: false, loading });
const BaseContactosPanel = dynamic(() => import("@/components/centroProspeccion/BaseContactosPanel"), { ssr: false, loading });
const CalidadCargaPage = dynamic(() => import("@/app/analisis/calidad-carga/page"), { ssr: false, loading });

export function CentroTabBar({ tab, onChange }: { tab: CentroTab; onChange: (t: CentroTab) => void }) {
  return (
    <div
      role="tablist"
      aria-label="Centro de prospección"
      style={{
        display: "flex", gap: 4, flexWrap: "wrap", background: "#fff", borderRadius: 12, padding: 6,
        boxShadow: "0 1px 0 rgba(38,33,92,.04)", marginBottom: 16, maxWidth: 1640,
      }}
    >
      {CENTRO_TABS.map((t) => {
        const on = t.key === tab;
        return (
          <button
            key={t.key}
            role="tab"
            aria-selected={on}
            title={t.hint}
            onClick={() => onChange(t.key)}
            style={{
              border: 0, cursor: "pointer", borderRadius: 8, padding: "8px 14px", fontSize: 13.5,
              fontFamily: "inherit", fontWeight: on ? 600 : 500,
              background: on ? "rgba(61,40,120,.08)" : "transparent", color: on ? "#3D2878" : "#6B6884",
            }}
          >
            {t.label}
          </button>
        );
      })}
      <a
        href="/api/centro/guia"
        target="_blank"
        rel="noopener"
        title="Cómo trabajar con el Centro y la IA: tu semana, paso a paso y reglas"
        style={{
          marginLeft: "auto", alignSelf: "center", borderRadius: 8, padding: "8px 14px", fontSize: 13.5,
          fontWeight: 600, color: "#1f8f88", textDecoration: "none", background: "rgba(98,224,216,.15)",
        }}
      >
        Guía del equipo (PDF)
      </a>
    </div>
  );
}

function SubTabs<T extends string>({ items, value, onChange }: { items: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
      {items.map((i) => (
        <button key={i.key} onClick={() => onChange(i.key)} style={{
          border: `1px solid ${i.key === value ? "#3D2878" : "#E3E0EF"}`, borderRadius: 999, padding: "5px 12px", fontSize: 13, cursor: "pointer",
          fontFamily: "inherit", background: i.key === value ? "#3D2878" : "#fff", color: i.key === value ? "#fff" : "#4A4766",
        }}>{i.label}</button>
      ))}
    </div>
  );
}

export function CentroTabPanel({ tab, sub, onSub, onGo, onLegacyView }: {
  tab: CentroTab; sub: ContactosSub; onSub: (s: ContactosSub) => void; onGo: (t: CentroTab) => void; onLegacyView: (view: string) => void;
}) {
  if (tab === "inicio") return (<><CentroInicio onGo={(t) => isCentroTab(t) && onGo(t)} /><DashboardPage /></>);
  if (tab === "empresas") return <EmpresasPage />;
  if (tab === "contactos") return (
    <>
      <SubTabs value={sub} onChange={onSub} items={[
        { key: "ia", label: "Contactos sugeridos" }, { key: "busqueda", label: "Búsqueda manual" }, { key: "receptivos", label: "Ya mostraron interés" },
      ]} />
      {sub === "busqueda" ? <BusquedaManualPage /> : sub === "receptivos" ? <ReceptivosPanel /> : <ContactosPage />}
    </>
  );
  if (tab === "calidad") return <CalidadCargaPage />;
  if (tab === "admin") return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14, maxWidth: 1640 }}>
        <button className="btn" onClick={() => onLegacyView("comp")} style={adminBtn}>Comparación 2025 vs 2026</button>
        <button className="btn" onClick={() => onLegacyView("mant")} style={adminBtn}>Mantenimiento del portal</button>
        <button className="btn" onClick={() => onLegacyView("registro")} style={adminBtn}>Registro de avance (histórico)</button>
      </div>
      <BaseContactosPanel />
    </>
  );
  return null;
}
const adminBtn: React.CSSProperties = { border: "1px solid #E3E0EF", borderRadius: 8, padding: "7px 12px", fontSize: 13, background: "#fff", cursor: "pointer", fontFamily: "inherit", color: "#3D2878" };
