import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  getLearnings,
  generateLearnings,
  toggleLearningItem,
  deleteLearningItem,
} from "@/lib/marketLearnings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function getClient(clientId: string) {
  const { data } = await supabaseAdmin().from("clients").select("id, name").eq("id", clientId).maybeSingle();
  return data as { id: string; name: string } | null;
}

// GET ?client_id= → devuelve los aprendizajes actuales
export async function GET(req: NextRequest) {
  const clientId = req.nextUrl.searchParams.get("client_id");
  if (!clientId) return NextResponse.json({ error: "Se requiere client_id" }, { status: 400 });
  const data = await getLearnings(clientId);
  return NextResponse.json(data);
}

// POST → acciones: generate | toggle | delete
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { client_id, action, item_id, activo } = body;
  if (!client_id) return NextResponse.json({ error: "Se requiere client_id" }, { status: 400 });

  if (action === "generate") {
    const client = await getClient(client_id);
    if (!client) return NextResponse.json({ error: "Cliente no encontrado" }, { status: 404 });
    const { data, skipped } = await generateLearnings(client_id, client.name);
    return NextResponse.json({ ...data, skipped: skipped ?? null });
  }

  if (action === "toggle") {
    if (!item_id || activo === undefined) return NextResponse.json({ error: "Faltan item_id y activo" }, { status: 400 });
    const data = await toggleLearningItem(client_id, item_id, Boolean(activo));
    return NextResponse.json(data);
  }

  if (action === "delete") {
    if (!item_id) return NextResponse.json({ error: "Falta item_id" }, { status: 400 });
    const data = await deleteLearningItem(client_id, item_id);
    return NextResponse.json(data);
  }

  return NextResponse.json({ error: "Acción no reconocida" }, { status: 400 });
}
