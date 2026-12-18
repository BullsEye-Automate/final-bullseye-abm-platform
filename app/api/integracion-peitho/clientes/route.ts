import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { peithoKeyOk } from "@/lib/peithoInbound";

export const dynamic = "force-dynamic";

// Clientes que tienen Peitho contratado ("Incluir Peitho" en Config. cliente,
// client_configs.peitho_enabled). Peitho lo usa para grabar e investigar solo
// las reuniones de esos clientes. Lo llama el backend de Peitho con
// x-peitho-integration-key (ruta pública en middleware.ts).
export async function GET(req: NextRequest) {
  if (!peithoKeyOk(req)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const db = supabaseAdmin();
  const { data: cfg, error } = await db.from("client_configs").select("client_id").eq("peitho_enabled", true);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const ids = (cfg ?? []).map((r) => (r as { client_id: string }).client_id);
  if (!ids.length) return NextResponse.json({ clientes: [] });
  const { data: rows, error: e2 } = await db.from("clients").select("id, name, slug").in("id", ids);
  if (e2) return NextResponse.json({ error: e2.message }, { status: 500 });
  return NextResponse.json({ clientes: rows ?? [] });
}
