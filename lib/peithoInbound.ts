import { timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";

// Llamadas de Peitho hacia el portal (/api/integracion-peitho/*): misma clave
// compartida que usa el portal para llamar a Peitho (PEITHO_INTEGRATION_KEY),
// en el header x-peitho-integration-key. Sin clave configurada, todo se
// rechaza.
export function peithoKeyOk(req: NextRequest): boolean {
  const expected = process.env.PEITHO_INTEGRATION_KEY;
  const got = req.headers.get("x-peitho-integration-key");
  if (!expected || !got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
