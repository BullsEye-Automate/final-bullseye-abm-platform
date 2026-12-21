import { NextResponse } from "next/server";

function backendUrl(): string {
  return process.env.PEITHO_BACKEND_URL ?? "http://localhost:3001";
}

// Proxy server-side hacia POST /public/research/:token/solicitar (18-12-2026):
// el botón "Pedir research completo" de /research-compartido corre en el
// navegador de alguien sin sesión, y PEITHO_BACKEND_URL solo existe del lado
// del servidor. Va bajo /api/public para que middleware.ts no pida login.
export async function POST(req: Request, { params }: { params: { token: string } }) {
  const body = await req.text();
  try {
    const res = await fetch(`${backendUrl()}/public/research/${encodeURIComponent(params.token)}/solicitar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: "No se pudo enviar la solicitud" }, { status: 502 });
  }
}
