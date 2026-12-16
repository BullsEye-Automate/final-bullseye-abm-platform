"use client";

import "@/components/radar/radar.css";
import { useMemo } from "react";
import { PARTS, PART_SLUGS } from "@/lib/radarAbm/render";
import { DEFAULT_CONFIG } from "@/lib/radarAbm/dictionaries";
import RadarReport, { visibleParts } from "@/components/radar/RadarReport";
import { PART_ICONS } from "@/components/radar/partIcons";
import { demoPulsoDataset } from "@/lib/demoMode/pulso";
import { demoPulsoOverrides } from "./DemoPulsoSections";

// Modo Demo → Análisis → Pulso ABM: el informe completo del cliente ficticio,
// solo con las vistas del recorrido de la demo (sin tablas internas, anexo
// de validación ni inteligencia KAM).
export const DEMO_PARTS = ["vision-ejecutiva", "cuentas-objetivo", "avance-cuentas", "reuniones", "feedback-manual", "peitho", "voz-mercado", "icp-proyecto"];

export default function DemoPulso({ view, onView }: { view: number; onView: (v: number) => void }) {
  const dataset = useMemo(() => demoPulsoDataset(), []);
  const overrides = useMemo(() => demoPulsoOverrides(), []);
  const parts = visibleParts("internal").filter((i) => DEMO_PARTS.includes(PART_SLUGS[i]));
  const shown = parts.includes(view) ? view : parts[0];
  return (
    <div className="ra-root">
      <div className="ra-layout">
        <nav className="ra-nav" aria-label="Partes del informe">
          <div className="ra-grp">Informe</div>
          {parts.map((i) => {
            const Icon = PART_ICONS[i];
            return (
              <button key={i} className={i === shown ? "on" : ""} onClick={() => onView(i)}>
                <Icon size={16} stroke={1.6} /> <span>{PARTS[i][1]}</span>
              </button>
            );
          })}
        </nav>
        <div style={{ minWidth: 0 }}>
          <div style={{ height: 10 }} />
          <RadarReport
            dataset={dataset}
            config={DEFAULT_CONFIG}
            view={shown}
            onView={onView}
            audience="internal"
            clientId={null}
            allowedParts={DEMO_PARTS}
            reactOverrides={overrides}
            showcase
          />
        </div>
      </div>
    </div>
  );
}
