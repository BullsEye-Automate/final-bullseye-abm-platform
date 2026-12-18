// Contratos (BETA, dic-2026, pedido de Ingri): campos de entrada manual,
// listas cerradas y validación. Puro (lo usan la API, el formulario, el
// script de carga y las pruebas). Un documento por contrato en la colección
// "contratos" de centro_docs. Los campos calculados (término, días, aviso,
// semáforo, alerta, valor total) NUNCA se guardan: ver compute.ts.

export const TIPOS_SERVICIO = ["Peitho", "Consultoría", "Peitho + Consultoría"] as const;
export const ESTADOS = ["Activo", "Por renovar", "En negociación", "Pausado", "Terminado"] as const;
export const MONEDAS = ["CLP", "UF", "USD"] as const;
export const SI_NO = ["Sí", "No"] as const;
export const UPSELLING_ESTADOS = ["Por explorar", "Identificado", "En propuesta", "Ganado", "Perdido", "No aplica"] as const;
export const ETAPAS = [
  "Por confirmar", "Propuesta enviada", "Propuesta aceptada", "Contrato enviado", "Contrato firmado",
  "Vigente", "En renovación", "Terminado", "Perdida",
] as const;
export const TIPOS_CONTRATO = ["Inicial", "Renovación"] as const;
export const MEDIOS_ACEPTACION = ["Firma en PDF", "Firma manuscrita", "Correo", "WhatsApp"] as const;

type FieldKind = "text" | "longtext" | "date" | "int" | "number" | "url" | "select";
export type FieldDef = { key: string; label: string; kind: FieldKind; options?: readonly string[]; group: GroupKey };

export const GROUPS = {
  general: "Datos generales",
  fechas: "Fechas y renovación",
  condiciones: "Condiciones",
  comercial: "Proceso comercial",
  upselling: "Upselling",
  contacto: "Contacto y notas",
} as const;
export type GroupKey = keyof typeof GROUPS;

export const FIELDS: FieldDef[] = [
  { key: "cliente", label: "Cliente", kind: "text", group: "general" },
  { key: "razonSocial", label: "Razón social", kind: "text", group: "general" },
  { key: "tipoServicio", label: "Tipo de servicio", kind: "select", options: TIPOS_SERVICIO, group: "general" },
  { key: "estado", label: "Estado", kind: "select", options: ESTADOS, group: "general" },
  { key: "servicios", label: "Servicios", kind: "longtext", group: "general" },
  { key: "tipoContrato", label: "Tipo de contrato", kind: "select", options: TIPOS_CONTRATO, group: "general" },
  { key: "numeroRenovacion", label: "N° de renovación", kind: "int", group: "general" },
  { key: "responsable", label: "Responsable", kind: "text", group: "general" },
  { key: "kam", label: "KAM de la cuenta", kind: "text", group: "general" },
  { key: "control", label: "Control", kind: "text", group: "general" },

  { key: "fechaInicio", label: "Inicio del servicio", kind: "date", group: "fechas" },
  { key: "duracionMeses", label: "Duración (meses)", kind: "int", group: "fechas" },
  { key: "renovacionAutomatica", label: "Renovación automática", kind: "select", options: SI_NO, group: "fechas" },
  { key: "diasAviso", label: "Días de aviso", kind: "int", group: "fechas" },
  { key: "inicioImplementacion", label: "Inicio de la implementación", kind: "date", group: "fechas" },

  { key: "moneda", label: "Moneda", kind: "select", options: MONEDAS, group: "condiciones" },
  { key: "valorMensual", label: "Valor mensual", kind: "number", group: "condiciones" },
  { key: "condicionesPago", label: "Condiciones de pago", kind: "longtext", group: "condiciones" },
  { key: "clausulas", label: "Cláusulas", kind: "longtext", group: "condiciones" },

  { key: "etapa", label: "Etapa", kind: "select", options: ETAPAS, group: "comercial" },
  { key: "referenciaPropuesta", label: "Referencia de la propuesta", kind: "text", group: "comercial" },
  { key: "cerroVendedor", label: "Cerró (vendedor)", kind: "text", group: "comercial" },
  { key: "propuestaEnviada", label: "Propuesta enviada", kind: "date", group: "comercial" },
  { key: "propuestaAceptada", label: "Propuesta aceptada", kind: "date", group: "comercial" },
  { key: "medioAceptacion", label: "Medio de aceptación", kind: "select", options: MEDIOS_ACEPTACION, group: "comercial" },
  { key: "contratoFirmado", label: "Contrato firmado", kind: "date", group: "comercial" },

  { key: "upsellingEstado", label: "Estado del upselling", kind: "select", options: UPSELLING_ESTADOS, group: "upselling" },
  { key: "upsellingDetalle", label: "Oportunidad", kind: "longtext", group: "upselling" },
  { key: "upsellingValorMensual", label: "Valor mensual del upselling", kind: "number", group: "upselling" },

  { key: "contactoCliente", label: "Contacto del cliente", kind: "text", group: "contacto" },
  { key: "linkContrato", label: "Link al contrato", kind: "url", group: "contacto" },
  { key: "notas", label: "Notas", kind: "longtext", group: "contacto" },
];

export const FIELD_BY_KEY: Record<string, FieldDef> = Object.fromEntries(FIELDS.map((f) => [f.key, f]));
// clienteId = «ID Cliente» de la Maestra (pestaña Maestra IA = id del cliente en la app); se elige en el formulario
export const EDITABLE_KEYS = FIELDS.map((f) => f.key);

export type ContratoData = Record<string, string | number | null> & { cliente?: string | null; clienteId?: string | null };
export type Contrato = { id: string; version: number; updatedAt: string; data: ContratoData };

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

// Normaliza y valida un cambio. Vacío ("" o null) = null (queda «Sin dato»).
// Devuelve los valores limpios y los errores por campo.
export function validateContrato(input: Record<string, unknown>, opts: { partial?: boolean } = {}): {
  data: ContratoData; errors: Record<string, string>;
} {
  const data: ContratoData = {};
  const errors: Record<string, string> = {};
  for (const f of FIELDS) {
    if (!(f.key in input)) continue;
    const raw = input[f.key];
    const s = raw == null ? "" : typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : null;
    if (s === null) { errors[f.key] = "Valor no válido"; continue; }
    if (s === "") { data[f.key] = null; continue; }
    switch (f.kind) {
      case "select":
        if (!f.options!.includes(s)) errors[f.key] = `Debe ser una de: ${f.options!.join(", ")}`;
        else data[f.key] = s;
        break;
      case "date":
        if (!isValidDate(s)) errors[f.key] = "Fecha no válida (AAAA-MM-DD)";
        else data[f.key] = s;
        break;
      case "int": {
        const n = Number(s);
        const min = f.key === "numeroRenovacion" || f.key === "diasAviso" ? 0 : 1;
        if (!Number.isInteger(n) || n < min) errors[f.key] = min === 0 ? "Debe ser un número entero, 0 o mayor" : "Debe ser un número entero positivo";
        else data[f.key] = n;
        break;
      }
      case "number": {
        const n = Number(s.replace(",", "."));
        if (!Number.isFinite(n) || n <= 0) errors[f.key] = "Debe ser un número positivo";
        else data[f.key] = n;
        break;
      }
      case "url":
        if (!/^https:\/\/\S+$/i.test(s)) errors[f.key] = "Debe empezar con https://";
        else data[f.key] = s;
        break;
      default:
        if (s.length > 5000) errors[f.key] = "Texto demasiado largo";
        else data[f.key] = s;
    }
  }
  if (!opts.partial && !data.cliente) errors.cliente = "El cliente es obligatorio";
  if (opts.partial && "cliente" in input && !data.cliente) errors.cliente = "El cliente es obligatorio";
  return { data, errors };
}

// Muestra AAAA-MM-DD como dd-mm-aaaa
export function fmtFecha(s: unknown): string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return "Sin dato";
  return `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`;
}
