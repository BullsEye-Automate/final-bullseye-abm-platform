import { makePersonResolver, readMaster } from "@/lib/celulasSdr/sheets";
import { searchAll } from "@/lib/radarAbm/server/hubspot";
import { armar, type CarteraSdr, type Registro } from "./carteraSdr";
import { normalizeSdrName as norm } from "@/lib/sdrAnalytics";
import { guardarCartera, leerCartera } from "./store";

// Lee del HubSpot de BullsEye (solo lectura) las propiedades de la cuenta BullsEye:
// «Status de la asignación - SDR BullsEye» y «SDR - BullsEye» en empresas,
// «Asignación BullsEye por llamar - BullsEye» y «SDR Asignado - BullsEye» en contactos.
const E = { estado: "status_de_la_asignacion___sdr_bullseye", sdr: "sdr___bullseye_r", titular: "cliente_bullseye_empresa" };
const C = { estado: "asignacion_bullseye_por_llamar___bullseye", sdr: "sdr_asignada___bullseye", titular: "cliente_bullseye" };
const MINUTOS = 30;

// Nombre completo y si sigue activo, según la Maestra; si no se puede leer queda el de HubSpot
async function personas(): Promise<(raw: string) => { nombre: string; activo: boolean | null }> {
  try {
    const { people } = await readMaster(process.env.GOOGLE_SHEETS_MEETINGS_ID ?? "", []);
    const resolver = makePersonResolver(people);
    return (raw) => {
      let r = resolver(raw);
      const m = norm(raw).match(/^(\S+) (\S)$/); // «Consuelo C»: nombre + inicial del apellido
      if (!r.known && m) {
        const x = people.filter((p) => { const [n, ...ap] = norm(p.name).split(" "); return n === m[1] && ap.some((a) => a[0] === m[2]); });
        if (x.length === 1) r = { name: x[0].name, known: true };
      }
      return { nombre: r.name, activo: people.find((p) => norm(p.name) === norm(r.name))?.active ?? null };
    };
  } catch (e) {
    console.error("Gestión Comercial, Maestra:", (e as Error).message);
    return (raw) => ({ nombre: raw, activo: null });
  }
}

export async function carteraSdr(releer: boolean): Promise<CarteraSdr> {
  const antes = await leerCartera().catch(() => null);
  if (antes && !releer && Date.now() - Date.parse(antes.at) < MINUTOS * 60_000) return antes;
  const con = (p: string) => ({ filters: [{ propertyName: p, operator: "HAS_PROPERTY" }] });
  const [quien, emp, ct] = await Promise.all([
    personas(),
    searchAll("companies", [con(E.estado), con(E.sdr)], [...Object.values(E), "name"]),
    searchAll("contacts", [con(C.estado)], [...Object.values(C), "associatedcompanyid", "firstname", "lastname", "jobtitle", "company"]),
  ]);
  const reg = (P: typeof E) => (r: { id: string; properties: Record<string, string | null> }): Registro => {
    const p = r.properties;
    return { id: r.id, estado: p[P.estado] ?? "", sdr: p[P.sdr] ?? "", titular: p[P.titular] ?? "", empresa: p.associatedcompanyid ?? "", nombre: p.name ?? [p.firstname, p.lastname].filter(Boolean).join(" "), cargo: p.jobtitle ?? "", empresaNombre: p.company ?? "" };
  };
  const x: CarteraSdr = { ...armar(emp.map(reg(E)), ct.map(reg(C)), quien), at: new Date().toISOString(), portal: Number(process.env.HUBSPOT_PORTAL_ID) || 25153925 };
  await guardarCartera(x).catch((e) => console.error("Gestión Comercial, cartera SDR:", (e as Error).message));
  return x;
}
