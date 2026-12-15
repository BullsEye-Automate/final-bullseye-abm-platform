"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { VoiceReport } from "@/lib/radarAbm/server/marketVoice";

// Informe de lo que dicen los prospectos en las llamadas de Allo
// (lib/radarAbm/server/marketVoice.ts). Lo usan «Lo que dicen los prospectos»
// y «Objeciones» de Voz del mercado: se pide una sola vez por cliente y
// período (la ruta clasifica al vuelo las llamadas nuevas, hasta ~35 s).
const cache = new Map<string, Promise<VoiceReport>>();

// Ruta del informe fuera de la vista interna. Sin proveedor = la del portal
// del cliente (lo de siempre); ACTI · Red de Negocios usa la suya, que revisa
// el plan del socio.
export const VoiceUrlContext = createContext<string | null>(null);

export function useVoiceReport(audience: "internal" | "portal", clientId: string | null | undefined, days: number) {
  const base = useContext(VoiceUrlContext) ?? "/api/portal/radar/voz-mercado";
  const [data, setData] = useState<VoiceReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (audience === "internal" && !clientId) return;
    const url = audience === "internal" ? `/api/radar-abm/voz-mercado?client_id=${clientId}&days=${days}` : `${base}?days=${days}`;
    let p = cache.get(url);
    if (!p) {
      p = fetch(url, { cache: "no-store" }).then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? "No se pudo cargar");
        return j as VoiceReport;
      });
      cache.set(url, p);
      p.catch(() => cache.delete(url));
      // Se vuelve a pedir pasados 10 min (llamadas nuevas clasificadas)
      setTimeout(() => cache.delete(url), 10 * 60_000);
    }
    let alive = true;
    setData(null); setError(null);
    p.then((d) => alive && setData(d)).catch((e) => alive && setError((e as Error).message));
    return () => { alive = false; };
  }, [audience, clientId, days, base]);
  return { data, error };
}
