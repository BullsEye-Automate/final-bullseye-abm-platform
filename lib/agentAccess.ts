import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { supabaseServer } from "@/lib/supabase/server";

// Acceso al agente de contenido (/chat, /chat-v2). Desde nov-2026 exige la
// sesión del equipo BullsEye (el middleware ya la pide; esto es la segunda
// barrera por si la ruta vuelve a quedar en la lista pública) y que el
// clientId sea un cliente real. Antes era público: cualquiera con la URL
// gastaba la llave de Claude.
export async function requireAgentAccess(
  clientId: unknown
): Promise<{ userId: string; response: null } | { userId: null; response: NextResponse }> {
  const { data } = await supabaseServer().auth.getUser();
  const user = data.user;
  if (!user) return { userId: null, response: NextResponse.json({ error: "No autenticado" }, { status: 401 }) };
  if (user.app_metadata?.role) {
    return { userId: null, response: NextResponse.json({ error: "Solo equipo BullsEye" }, { status: 403 }) };
  }
  if (typeof clientId !== "string" || !/^[0-9a-f-]{36}$/i.test(clientId)) {
    return { userId: null, response: NextResponse.json({ error: "clientId inválido" }, { status: 400 }) };
  }
  const { data: client } = await supabaseAdmin().from("clients").select("id").eq("id", clientId).maybeSingle();
  if (!client) return { userId: null, response: NextResponse.json({ error: "Cliente no encontrado" }, { status: 404 }) };
  return { userId: user.id, response: null };
}
