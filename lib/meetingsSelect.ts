import type { SupabaseClient } from "@supabase/supabase-js";

// Lee reuniones del mes (por fecha de la reunión) tolerando columnas
// opcionales que dependen de migraciones (ej. cliente_nombre, hora): si la
// base responde «column meetings.X does not exist», se quita esa columna y se
// reintenta. Así la vista funciona aunque una migración no se haya corrido.
export async function selectMeetingsInRange(db: SupabaseClient, columns: string[], from: string, to: string): Promise<Record<string, unknown>[]> {
  let cols = [...columns];
  for (let i = 0; i < columns.length; i++) {
    const { data, error } = await db.from("meetings").select(cols.join(", "))
      .gte("fecha_reunion", from).lte("fecha_reunion", to).order("fecha_reunion").limit(5000);
    if (!error) return (data ?? []) as unknown as Record<string, unknown>[];
    const missing = /column meetings\.(\w+) does not exist/.exec(error.message)?.[1];
    if (!missing || missing === "id" || missing === "fecha_reunion" || !cols.includes(missing)) throw new Error(error.message);
    console.warn(`[meetings] Falta la columna ${missing}; se lee sin ella.`);
    cols = cols.filter((c) => c !== missing);
  }
  throw new Error("No se pudieron leer las reuniones.");
}
