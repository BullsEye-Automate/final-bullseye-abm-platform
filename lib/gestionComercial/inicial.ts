import { leerPestanaInicial, respaldar } from "./respaldo";
import { cargarInicial } from "./server";
import { desmarcarCarga, leerRespaldo, marcarCarga } from "./store";

// Trae sola, y una única vez, la pestaña «Inicial» de la planilla conectada
// (pedido de Ingri: nadie tiene que cargar nada). Desde ahí manda el portal y la
// planilla es su copia. Si falla se reintenta al volver a abrir o en el cron;
// repetir no duplica, porque reconoce lo que ya entró.
export async function traerInicial(): Promise<void> {
  const r = await leerRespaldo();
  if (!r?.id || !(await marcarCarga(r.by))) return;
  try {
    const x = await leerPestanaInicial();
    if ("error" in x) {
      if (/no tiene una pestaña/.test(x.error)) return; // no hay nada que traer
      throw new Error(x.error);
    }
    const c = await cargarInicial(x.celdas, r.by);
    if (c.errores.length) console.error("[gestion-comercial] filas de «Inicial» sin cargar:", c.errores.join(" "));
  } catch (e) {
    await desmarcarCarga();
    console.error("[gestion-comercial] carga inicial:", (e as Error).message);
    return;
  }
  await respaldar();
}
