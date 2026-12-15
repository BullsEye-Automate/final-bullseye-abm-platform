import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/peithoAuth";

function backendUrl(): string {
  return process.env.PEITHO_BACKEND_URL ?? "http://localhost:3001";
}

// Proxy server-side hacia POST /meetings/manual (15-12-2026) — a diferencia
// de la Base de conocimiento (DocumentUploadForm, que sube directo al
// backend para esquivar el límite de 4.5MB de una función serverless de
// Vercel), acá se prefiere pasar por este proxy: una transcripción de
// reunión es texto, mucho más liviana que una presentación con imágenes, y
// el camino directo navegador→Railway resultó bloqueado en la red/navegador
// real de un usuario (confirmado con curl y con un Chromium real contra el
// propio backend en producción: la conexión directa funciona bien desde
// otros entornos, así que el bloqueo era local a esa red/navegador, no un
// bug del backend) — pasar por este mismo origen (app.peithob2b.com) evita
// ese tipo de bloqueo igual que ya evita CORS.
export async function POST(req: Request) {
  const token = await getAccessToken();
  const formData = await req.formData();
  const res = await fetch(`${backendUrl()}/meetings/manual`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  });
  const body = await res.json().catch(() => ({}));
  return NextResponse.json(body, { status: res.status });
}
