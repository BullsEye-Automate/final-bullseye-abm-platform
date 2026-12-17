import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { supabaseServer } from "@/lib/supabase/server";

// Preferencias del menú lateral por usuario (pedido de Ingri, 16-dic-2026):
// favoritos y secciones plegadas. Sin migración: una fila por usuario en
// allo_response_cache, `menu_prefs:<auth user id>` (5 años). Así se ven
// igual desde cualquier computador.

export const dynamic = "force-dynamic";

const PREFIX = "menu_prefs:";
const TTL_MS = 5 * 365 * 86_400_000;

type MenuPrefs = { favorites: string[]; collapsed: Record<string, boolean> };

function clean(body: any): MenuPrefs {
  const favorites = Array.isArray(body?.favorites)
    ? Array.from(new Set(body.favorites.filter((h: any) => typeof h === "string" && h.startsWith("/") && h.length < 200))).slice(0, 40) as string[]
    : [];
  const collapsed: Record<string, boolean> = {};
  if (body?.collapsed && typeof body.collapsed === "object") {
    for (const [k, v] of Object.entries(body.collapsed).slice(0, 40)) {
      if (typeof k === "string" && k.length < 60 && typeof v === "boolean") collapsed[k] = v;
    }
  }
  return { favorites, collapsed };
}

async function userId(): Promise<string | null> {
  const { data } = await supabaseServer().auth.getUser();
  return data.user?.id ?? null;
}

export async function GET() {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const { data } = await supabaseAdmin().from("allo_response_cache").select("response").eq("cache_key", PREFIX + id).maybeSingle();
  return NextResponse.json({ prefs: data?.response ? clean(data.response) : null });
}

export async function PUT(req: Request) {
  const id = await userId();
  if (!id) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });
  const prefs = clean(await req.json().catch(() => ({})));
  const { error } = await supabaseAdmin().from("allo_response_cache").upsert(
    { cache_key: PREFIX + id, response: prefs, expires_at: new Date(Date.now() + TTL_MS).toISOString() },
    { onConflict: "cache_key" }
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, prefs });
}
