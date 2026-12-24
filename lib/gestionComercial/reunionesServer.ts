import type { MeetingAnalysis, MeetingDetail, MeetingListItem } from "@/components/peitho/app/types";
import { addDays } from "@/lib/celulasSdr/calendar";
import { peithoGetJson, type PeithoClientRef } from "@/lib/peithoIntegration";
import { supabaseAdmin } from "@/lib/supabase";
import { chileDayKey } from "@/lib/timezone";
import { DIAS_ATRAS, unir, type Fila, type Reunion } from "./reuniones";

// Solo lectura. BullsEye es un cliente más del portal y de Peitho, así que se
// lee por la misma integración; no exige «Incluir Peitho» porque es propio.
export async function bullseye(): Promise<PeithoClientRef> {
  const { data, error } = await supabaseAdmin().from("clients").select("id, slug, name").ilike("name", "bullseye").limit(1);
  if (error) throw new Error(`No se pudo leer el cliente BullsEye: ${error.message}`);
  if (!data?.[0]) throw new Error("No se encontró el cliente BullsEye en el portal.");
  return data[0];
}

export async function reuniones(): Promise<{ hoy: string; reuniones: Reunion[]; avisoPeitho: string }> {
  const hoy = chileDayKey(new Date()), desde = addDays(hoy, -DIAS_ATRAS), c = await bullseye();
  let avisoPeitho = "";
  const [filas, peitho] = await Promise.all([
    supabaseAdmin().from("meetings").select("id, empresa, contacto_nombre, contacto_cargo, fecha_reunion, hora, realizado, responsable")
      .eq("client_id", c.id).gte("fecha_reunion", desde).order("fecha_reunion").limit(1000)
      .then(({ data, error }) => { if (error) throw new Error(`No se pudieron leer las reuniones: ${error.message}`); return (data ?? []) as Fila[]; }),
    peithoGetJson<MeetingListItem[]>(c, "/meetings?scope=past").catch((e) => {
      console.error("Gestión Comercial, Peitho:", (e as Error).message);
      avisoPeitho = "Peitho no respondió: se ven las reuniones, pero sin su puntuación. Vuelve a intentarlo en unos minutos.";
      return [] as MeetingListItem[];
    }),
  ]);
  const r = unir(filas, peitho, hoy);
  // Sin respuesta de Peitho no se puede decir que no la grabó
  return { hoy, avisoPeitho, reuniones: avisoPeitho ? r.map((x) => ({ ...x, sinNota: x.sinNota === "Aún no ocurre" ? x.sinNota : "Sin dato" })) : r };
}

// Peitho valida que la reunión sea de BullsEye. No se devuelve la transcripción.
export async function analisis(id: string): Promise<MeetingAnalysis | null> {
  if (!/^[A-Za-z0-9-]+$/.test(id)) return null;
  return (await peithoGetJson<MeetingDetail>(await bullseye(), `/meetings/${id}`)).analysis ?? null;
}
