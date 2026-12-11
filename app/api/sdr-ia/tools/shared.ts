import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { readCalendarConfig, validToolKey } from "@/lib/sdrIa/calendarTools";
import type { CalendarConfig } from "@/lib/sdrIa/calendar";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Webhooks que llama el agente de ElevenLabs durante la llamada (sin sesión).
// Ruta pública en middleware.ts: cada request debe traer x-sdr-ia-key con la
// clave que genera la app (sdr_ia:tool_secret) y que ElevenLabs guarda como
// secreto. Sin la clave correcta: 404, como el resto del laboratorio.
export async function toolContext(req: NextRequest): Promise<
  | { ok: true; client: { id: string; name: string }; cfg: CalendarConfig }
  | { ok: false; res: NextResponse }
> {
  if (!(await validToolKey(req.headers.get("x-sdr-ia-key")))) {
    return { ok: false, res: NextResponse.json({ error: "No encontrado" }, { status: 404 }) };
  }
  const id = req.nextUrl.searchParams.get("client_id") ?? "";
  if (!UUID_RE.test(id)) return { ok: false, res: NextResponse.json({ ok: false, error: "Cliente no válido" }, { status: 400 }) };
  const { data } = await supabaseAdmin().from("clients").select("id, name").eq("id", id).maybeSingle();
  if (!data) return { ok: false, res: NextResponse.json({ ok: false, error: "Cliente no válido" }, { status: 400 }) };
  const cfg = await readCalendarConfig(id);
  if (!cfg) {
    return { ok: false, res: NextResponse.json({ ok: false, error: "Agenda no configurada: ofrece que le escriban por correo para coordinar." }) };
  }
  return { ok: true, client: data as { id: string; name: string }, cfg };
}
