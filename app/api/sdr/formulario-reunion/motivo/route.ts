import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { cleanMotivo, motivoColumnFor, MOTIVO_MIN, writeMotivo } from "@/lib/formularioReunion/motivo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Guarda el motivo obligatorio de una reunión marcada «Reagendar» o «No» desde
// el Formulario de reuniones del portal (content/formulario-reunion/bridge.js):
// el Apps Script ya escribió el estado y aquí se escribe solo la celda del
// motivo en «API Reuniones - IA» (lib/formularioReunion/motivo.ts). Con sesión.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: NextRequest) {
  let email: string | null = null;
  try {
    email = (await supabaseServer().auth.getUser()).data.user?.email ?? null;
  } catch {}
  if (!email) return NextResponse.json({ error: "Sin sesión" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const estado = String(body?.estado ?? "");
  const motivo = cleanMotivo(body?.motivo);
  if (!motivoColumnFor(estado)) return NextResponse.json({ error: "Este estado no lleva motivo" }, { status: 400 });
  if (motivo.length < MOTIVO_MIN) return NextResponse.json({ error: "Escribe el motivo" }, { status: 400 });
  const str = (k: string) => String(body?.[k] ?? "").slice(0, 300).trim();
  const target = {
    row: Number.isInteger(body?.row) && body.row > 1 ? body.row : undefined,
    empresa: str("empresa"),
    contacto: str("contacto"),
    responsable: str("responsable"),
    fecha: str("fecha"),
  };
  if (!target.empresa) return NextResponse.json({ error: "Falta la empresa" }, { status: 400 });

  try {
    // Una reunión recién registrada puede tardar unos segundos en aparecer.
    let res = await writeMotivo(estado, motivo, target);
    for (let i = 0; i < 2 && !res.ok && res.reason === "not_found"; i++) {
      await sleep(4000);
      res = await writeMotivo(estado, motivo, target);
    }
    if (!res.ok) {
      return NextResponse.json({ error: "No se encontró la reunión en la planilla para guardar el motivo" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, row: res.row });
  } catch (err) {
    const msg = String((err as Error)?.message ?? err);
    if (/permission|403|insufficient/i.test(msg)) {
      return NextResponse.json({ error: "La app no tiene permiso de edición en la planilla" }, { status: 403 });
    }
    console.error("motivo reunión:", msg);
    return NextResponse.json({ error: msg || "Error interno" }, { status: 500 });
  }
}
