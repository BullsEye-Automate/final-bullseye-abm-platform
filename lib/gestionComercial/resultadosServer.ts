import { chileToday, monthEnd, monthStart, shiftMonth } from "@/lib/celulasSdr/calendar";
import { loadAlloMonth } from "@/lib/celulasSdr/server/allo";
import { supabaseAdmin } from "@/lib/supabase";
import { llamadas, resultados, type FilaPlanilla } from "./resultados";
import { bullseye } from "./reunionesServer";
import { limpio } from "./server";
import { listarSegs } from "./store";

// Solo lectura: cartera del portal, planilla de reuniones y Allo.
export async function verResultados(desde: string, hasta: string) {
  const c = await bullseye();
  const [segs, filas] = await Promise.all([
    listarSegs(),
    supabaseAdmin().from("meetings").select("id, empresa, contacto_nombre, fecha_agendamiento, fecha_reunion, realizado, responsable")
      .eq("client_id", c.id).order("fecha_agendamiento", { ascending: false, nullsFirst: false }).limit(1000)
      .then(({ data, error }) => { if (error) throw new Error(`No se pudieron leer las reuniones: ${error.message}`); return (data ?? []) as FilaPlanilla[]; }),
  ]);
  return { filas: resultados(segs.map(limpio), filas, monthStart(desde), monthEnd(hasta)) };
}

// Aparte: Allo puede tardar y lo demás no lo espera
export async function verLlamadas(desde: string, hasta: string) {
  const c = await bullseye(), hoy = chileToday().slice(0, 7), calls = [], evals = [];
  // De a un mes: Allo limita la velocidad y cada mes queda en caché
  for (let m = desde; m <= hasta && m <= hoy; m = shiftMonth(m, 1)) { const r = await loadAlloMonth(m); calls.push(...r.calls); evals.push(...r.evals); }
  return llamadas(calls, evals, c.id);
}
