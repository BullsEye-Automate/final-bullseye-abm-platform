"use client";

// Análisis de Peitho de una reunión (sin transcripción), para Reuniones y la ficha.
import { useEffect, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import AnalysisView from "@/components/peitho/app/AnalysisView";
import type { MeetingAnalysis } from "@/components/peitho/app/types";

export default function Analisis({ id }: { id: string }) {
  const [x, setX] = useState<{ a: MeetingAnalysis | null; error: string } | null>(null);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const r = await fetch(`/api/gestion-comercial/reuniones?id=${encodeURIComponent(id)}`).catch(() => null), j = await r?.json().catch(() => null);
      if (vivo) setX({ a: j?.analisis ?? null, error: r?.ok ? "" : j?.error ?? "No se pudo cargar el análisis." });
    })();
    return () => { vivo = false; };
  }, [id]);
  if (!x) return <p className="text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Cargando análisis…</p>;
  if (x.error) return <p role="alert" className="text-sm text-danger-fg">{x.error}</p>;
  if (!x.a) return <p className="text-sm text-ink-muted">Peitho aún no tiene el análisis de esta reunión.</p>;
  if (x.a.reunion_valida?.es_reunion_con_prospecto === false) return <p className="text-sm">Peitho no la puntuó porque no parece una reunión con el prospecto. {x.a.reunion_valida.motivo}</p>;
  return <AnalysisView analysis={x.a} ejecutivo={null} />;
}
