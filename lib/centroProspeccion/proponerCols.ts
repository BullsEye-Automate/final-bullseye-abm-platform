// Columnas del resultado de una solicitud (sin dependencias de servidor: lo usan las pruebas)

export type ColMap = { empresa: number; web: number; linkedin: number; pais: number; industria: number; tamano: number; fit: number; porque: number; fuente: number };

/** Ubica las columnas del resultado por su encabezado (el de la tarea programada y el del listado al instante). */
export function mapColumns(cols: string[]): ColMap {
  const low = cols.map((c) => String(c ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim());
  const find = (re: RegExp, not?: RegExp) => low.findIndex((c) => re.test(c) && !(not && not.test(c)));
  let empresa = find(/^empresa$|^nombre de la empresa$|^company$|^cuenta$/);
  if (empresa < 0) empresa = find(/empresa|razon social|company|cuenta/, /linkedin|sitio|web|tamano|emplead/);
  return {
    empresa: empresa < 0 ? 0 : empresa,
    web: find(/sitio|web|dominio|url/, /linkedin/),
    linkedin: find(/linkedin/),
    pais: find(/^pais|country/),
    industria: find(/industr|rubro|sector/),
    tamano: find(/tamano|emplead|size/),
    fit: find(/calce|fit/),
    porque: find(/por que|encaja|motivo|razon de/),
    fuente: find(/^fuente|source/),
  };
}

