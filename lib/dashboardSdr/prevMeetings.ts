import { supabaseAdmin } from "@/lib/supabase";

// Reuniones previas de un contacto (16-dic-2026, pedido de BullsEye / Robin):
// como las reuniones ya no quedan registradas en HubSpot (no se usan los paneles),
// el SDR no veía que un contacto ya había tenido reunión —con este u otro
// cliente— y se podían repetir reuniones (caso Melba Cueva, Grupo Gloria).
// Fuente: planilla de reuniones (tabla `meetings`), por nombre del contacto
// (sin tildes ni mayúsculas). Puede haber homónimos: se devuelve la empresa de la
// reunión para que el SDR lo compare. Sin teléfono ni correo del prospecto.

export type PrevMeeting = {
  clientId: string | null; client: string; emp: string; d: string | null; ag: string | null;
  st: string; opp: boolean; sdr: string | null;
};

const ST: Record<string, string> = { Si: "Realizada", No: "No-show", Reagendar: "Reprogramada", Pendiente: "Pendiente" };
const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const personKey = (s: string) => strip(s).replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean).join(" ");

type Row = { client_id: string | null; empresa: string; contacto_nombre: string | null; fecha_reunion: string | null; fecha_agendamiento: string | null; realizado: string; propuesta_oportunidad: string | null; responsable?: string | null };

// names: nombres tal como vienen del dashboard → { [nombre]: reuniones, de la más reciente a la más antigua }
export async function prevMeetingsByName(names: string[]): Promise<Record<string, PrevMeeting[]>> {
  const db = supabaseAdmin();
  // solo nombres con nombre y apellido (un nombre solo daría demasiados homónimos)
  const byKey = new Map<string, string[]>();
  for (const n of names) {
    const k = personKey(n);
    if (k.split(" ").length < 2) continue;
    (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(n);
  }
  const keys = Array.from(byKey.keys());
  const rows: Row[] = [];
  const COLS = "client_id, empresa, contacto_nombre, fecha_reunion, fecha_agendamiento, realizado, propuesta_oportunidad, responsable";
  for (let i = 0; i < keys.length; i += 160) {
    const chunk = keys.slice(i, i + 160);
    await Promise.all(Array.from({ length: Math.ceil(chunk.length / 40) }, (_, j) => chunk.slice(j * 40, j * 40 + 40)).map(async (part) => {
      // ilike por el nombre original (las tildes se comparan después con personKey)
      const pats = Array.from(new Set(part.flatMap((k) => byKey.get(k)!.map((n) => n.replace(/[,()%*\\"]/g, " ").replace(/\s+/g, " ").trim()))));
      const or = pats.map((n) => `contacto_nombre.ilike."${n}"`).join(",");
      const run = (cols: string) => db.from("meetings").select(cols).or(or).limit(1000) as unknown as Promise<{ data: unknown[] | null; error: { message: string } | null }>;
      let { data, error } = await run(COLS);
      if (error && /responsable/.test(error.message)) ({ data, error } = await run(COLS.replace(", responsable", "")));
      if (error) throw new Error(error.message);
      rows.push(...((data ?? []) as unknown as Row[]));
    }));
  }
  if (!rows.length) return {};
  const ids = Array.from(new Set(rows.map((r) => r.client_id).filter(Boolean) as string[]));
  const { data: cl } = ids.length ? await db.from("clients").select("id, name").in("id", ids) : { data: [] };
  const cName = new Map(((cl ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  const out: Record<string, PrevMeeting[]> = {};
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.contacto_nombre) continue;
    const k = personKey(r.contacto_nombre);
    const originals = byKey.get(k);
    if (!originals) continue;
    const id = `${k}|${r.client_id}|${r.empresa}|${r.fecha_reunion}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const m: PrevMeeting = {
      clientId: r.client_id, client: (r.client_id && cName.get(r.client_id)) || "Sin cliente", emp: r.empresa,
      d: r.fecha_reunion, ag: r.fecha_agendamiento, st: ST[r.realizado] ?? r.realizado,
      opp: strip(r.propuesta_oportunidad ?? "").trim() === "si", sdr: r.responsable ?? null,
    };
    for (const n of originals) (out[n] ??= []).push(m);
  }
  for (const list of Object.values(out)) list.sort((a, b) => String(b.d ?? b.ag ?? "").localeCompare(String(a.d ?? a.ag ?? "")));
  return out;
}
