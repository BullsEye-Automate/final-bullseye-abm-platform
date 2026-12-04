import { supabaseAdmin } from "@/lib/supabase";
import { loadSnapshot } from "@/lib/radarAbm/server/store";
import { loadClientLinks } from "../portalLink";
import { writeDoc } from "../store";
import { computeNumbers, type IntelNumbers } from "./numbers";
import type { IntelResult } from "./analyze";
import { loadGoalsByClient, type ClientGoal } from "./goals";
import { computeStock, stockPriority, stockSummary, type StockInfo } from "./stock";

// Semana del Centro de un cliente (antes «Inteligencia de la semana»; desde
// dic-2026 = stock para la semana siguiente, sin IA). Se guarda en centro_intel
// (una fila por cliente y semana).
// También deja un resumen legible en centro_docs/resultados para que la
// tarea programada del viernes ("Propuesta" del plan) lo lea por el conector.

const DAY = 86_400_000;
// Fecha de Chile (AAAA-MM-DD)
export function chileDate(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(d);
}
// Lunes de la semana que se planifica: el próximo lunes (o hoy si es lunes)
export function planningMonday(d = new Date()): string {
  const today = new Date(`${chileDate(d)}T12:00:00Z`);
  const w = today.getUTCDay();
  const add = w === 1 ? 0 : (8 - w) % 7;
  return new Date(today.getTime() + add * DAY).toISOString().slice(0, 10);
}

export type IntelRow = {
  id: string;
  client_id: string;
  semana: string;
  status: "ok" | "sin_datos" | "error";
  numbers: IntelNumbers | Record<string, never>;
  result: IntelResult | Record<string, never>;
  error: string | null;
  model: string | null;
  cost_usd: number | null;
  generated_at: string;
  updated_at: string;
  updated_by: string | null;
};

// Desde el 3-dic-2026 (pedido de BullsEye) la semana del Centro ya no pasa por
// la IA: no propone cambios de ICP ni otros tipos de empresa (eso queda para
// Peitho). Solo calcula el stock que necesita cada cliente según lo que
// gestionaron los SDR en la semana (stock.ts). El resultado mantiene la forma
// anterior (propuestas, recordatorios y calidad de datos vacíos) para no romper
// el plan semanal ni las recomendaciones del domingo, que leen empresas_sugeridas.
export async function runClientIntel(clientId: string, by = "cron"): Promise<IntelRow> {
  const db = supabaseAdmin();
  const semana = planningMonday();

  const { data: client } = await db.from("clients").select("id, name").eq("id", clientId).maybeSingle();
  if (!client) throw new Error("Cliente no encontrado");

  const save = async (row: Partial<IntelRow>) => {
    const { data, error } = await db.from("centro_intel").upsert({
      client_id: clientId, semana, updated_at: new Date().toISOString(), updated_by: by, generated_at: new Date().toISOString(), ...row,
    }, { onConflict: "client_id,semana" }).select("*").single();
    if (error) throw new Error(error.message);
    return data as IntelRow;
  };

  try {
    const [links, snap] = await Promise.all([loadClientLinks(), loadSnapshot(clientId, "full").catch(() => null)]);
    const ds = snap?.dataset ?? null;
    const numbers = computeNumbers(ds);
    let goal: ClientGoal | null = null;
    try {
      goal = (await loadGoalsByClient(chileDate()))[clientId] ?? null;
    } catch (e) {
      console.warn("[centro-stock] meta del mes:", (e as Error).message);
    }
    const stock = await computeStock(db, clientId, ds, numbers, goal);
    if (!numbers || !stock) {
      return await save({ status: "sin_datos", numbers: {}, result: {}, error: "Sin informe de Pulso ABM sincronizado", model: null, cost_usd: null });
    }
    const { resumen, motivo } = stockSummary(stock, goal);
    const result = {
      resumen, prioridad: stockPriority(stock, goal), empresas_sugeridas: stock.empresasNecesarias, motivo_cantidad: motivo,
      donde_prospectar: [], propuestas: [], recordatorios: [], calidad_datos: [], minuta: "", stock,
    } as unknown as IntelResult;
    const fichas = (links.fichasByClient.get(clientId) ?? []).filter((f) => f.data.estado !== "pausado");
    const row = await save({
      status: "ok",
      numbers: { ...numbers, ...(goal ? { meta: goal } : {}), stock } as unknown as IntelRow["numbers"],
      result, error: null, model: null, cost_usd: 0,
    });
    await writeSummaryDoc(client.name, fichas.map((f) => f.id), row).catch((e) => console.warn("[centro-stock] resumen:", (e as Error).message));
    return row;
  } catch (e) {
    return await save({ status: "error", error: (e as Error).message.slice(0, 500), numbers: {}, result: {} });
  }
}

// Resumen en texto para las tareas programadas (conector MCP: colección resultados)
export async function writeSummaryDoc(cliente: string, fichaIds: string[], row: IntelRow) {
  const r = row.result as IntelResult;
  const n = row.numbers as IntelNumbers;
  const st = (n as unknown as { stock?: StockInfo }).stock;
  const g = (n as unknown as { meta?: ClientGoal }).meta;
  const texto = [
    `Stock para la semana del ${row.semana} — ${cliente}`,
    `Prioridad ${r.prioridad}${(st as { prioritario?: boolean } | undefined)?.prioritario ? " · CLIENTE PRIORITARIO (stock objetivo 15 días, calce con el ICP más exigente)" : ""}. Sugerido para el plan: ${r.empresas_sugeridas} empresas. Necesidad estricta de stock: ${(st as { necesidadPlan?: number } | undefined)?.necesidadPlan ?? st?.empresasNecesarias ?? 0} empresas.`,
    r.motivo_cantidad,
    r.resumen,
    st ? `Detalle: ${st.gestionadosSemana} contactos gestionados por primera vez esta semana (${st.ritmoDiario}/día, fuente ${st.ritmoFuente}); ${st.sinGestion} sin gestionar; ${st.enCaminoEmpresas} empresas aprobadas esperando contactos (≈ ${st.enCaminoContactos} contactos, ${st.contactosPorEmpresa} por empresa); ${st.diasStock ?? "s/i"} días hábiles de stock; objetivo ${st.objetivoDias} días; faltan ${st.contactosNecesarios} contactos.` : "",
    g ? `Meta de reuniones del mes: ${g.realizadas} realizadas de ${g.meta} (${g.porRealizar} por realizar${g.cumplida ? ", cumplida" : `, faltan ${g.faltan}`}).` : "",
  ].filter(Boolean).join("\n\n");
  await writeDoc({
    collection: "resultados",
    docId: `intel_${row.semana}_${row.client_id.slice(0, 8)}`,
    data: { tipo: "inteligencia", semana: row.semana, cliente, clientId: row.client_id, fichas: fichaIds, texto, actualizado: new Date().toISOString() },
    mode: "set", by: "inteligencia", source: "automation",
  });
}
