import type { Cambio } from "./rules";
import { guardarCambio, leerCambio } from "./store";

// Valor de la UF y del dólar en pesos (mindicador.cl), una vez al día. Si no
// responde se usa el último guardado; la pantalla muestra de qué día es.
export async function valorCambio(hoy: string): Promise<Cambio | null> {
  const antes = await leerCambio().catch(() => null);
  if (antes?.dia === hoy) return antes;
  try {
    const r = await fetch("https://mindicador.cl/api", { cache: "no-store", signal: AbortSignal.timeout(6000) });
    const j = (await r.json()) as { uf?: { valor?: number }; dolar?: { valor?: number } };
    const uf = Number(j.uf?.valor), dolar = Number(j.dolar?.valor);
    if (!r.ok || !(uf > 0) || !(dolar > 0)) return antes;
    const c = { dia: hoy, uf, dolar };
    await guardarCambio(c).catch(() => {});
    return c;
  } catch { return antes; }
}
