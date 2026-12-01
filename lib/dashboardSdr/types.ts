// Dashboard SDR (/sdr/dashboard): tipos compartidos entre servidor y navegador.
// Claves cortas para que la respuesta pese poco (un SDR puede tener miles de
// contactos asignados entre todos sus clientes).

export type SdrCompany = {
  id: string;          // único en todo el dashboard: "<cuenta>:<id HubSpot>"
  hs: string;          // id de HubSpot (para cambiar el status)
  c: string;           // cliente (cuenta de Pulso ABM)
  n: string;           // nombre de la empresa
  st: string;          // Status de la asignación - <cliente>
  pais: string;
  ind: string | null;  // industria
  nct: number;         // contactos asociados (universo del cliente)
  nmg: number;         // contactos gestionados (status distinto de por gestionar)
  msch: number;        // reuniones agendadas (histórico del informe)
  mheld: number;       // reuniones realizadas
  asg: string;         // fecha de asignación (YYYY-MM-DD; sin propiedad en HubSpot, la de creación)
  next?: string;       // fecha de próximo seguimiento
  tr?: 1;              // tiene al menos un llamado (empresa o sus contactos)
  lv?: 1;              // leída en vivo de HubSpot (Mis listas), aún no está en el informe de Pulso
};

export type SdrContact = {
  id: string;          // "<cuenta>:<id HubSpot>"
  hs: string;          // id de HubSpot
  co: string;          // id de la empresa (mismo formato que SdrCompany.id)
  con: string;         // nombre de la empresa
  c: string;           // cliente
  n: string;
  cargo: string;
  st: string;          // Asignación BullsEye por llamar - <cliente>
  sen?: string;        // seniority (derivado del cargo)
  area?: string;       // área (derivada del cargo)
  next?: string;       // próxima actividad (HubSpot)
  tr?: 1;              // tiene al menos un llamado
  ph?: 0 | 1;          // tiene teléfono (sin el campo: el informe aún no trae el dato)
  ml?: 0 | 1;          // tiene correo
  lk?: 0 | 1;          // tiene LinkedIn
};

// Reunión de la planilla (API Reuniones) cuyo responsable es el SDR
export type SdrMeeting = {
  id?: string;         // id de la reunión (tabla meetings)
  c: string;           // cliente
  co: string;          // id de la empresa ("" si no calza con una empresa del universo)
  con: string;         // empresa
  ctn: string;         // contacto
  sen?: string;        // seniority del contacto (si calza con un contacto)
  area?: string;
  ag: string;          // fecha de agendamiento (YYYY-MM-DD)
  f: string;           // fecha de la reunión
  st: string;          // Realizada / Pendiente / Reprogramada / No-show
  hora?: string;       // HH:MM
  cargo?: string;      // cargo del contacto (planilla)
  org?: string;        // origen
  opp?: string;        // Propuesta / Oportunidad
  nt?: string;         // comentario de la planilla (columna notas; se lee en vivo al abrir)
  fc?: 1;              // marcada «Reunión comisionable» (allo_response_cache; solo para quien puede verla)
};

export type SdrSlice = {
  key: string;
  name: string;
  companies: SdrCompany[];
  contacts: SdrContact[];
  meetings: SdrMeeting[];
  goals: Record<string, number>;   // meta de reuniones del mes por cliente (Asignación)
  ctData: Record<string, boolean>; // cliente → el informe trae teléfono / correo / LinkedIn
  // cliente → registro en la app y cuenta dentro del HubSpot (para escribir el status); edit = se puede escribir
  accts: Record<string, { id: string; sub: string | null; edit: boolean; portal?: number }>; // portal = cuenta de HubSpot (para los links)
  // Llamadas del mes por cliente en su cartera (Pulso): total, conectadas y contactos distintos llamados
  calls?: Record<string, { calls: number; conn: number; cts: number }>;
};

// Resumen por SDR para la vista de la líder (se calcula en el servidor)
export type SdrSummary = {
  cos: number; unw: number; est: number; seg: number; sta: number; reu: number; hs: number;
  ag: number; re: number; ns: number; pe: number; withMtg: number;
  goal: number; goalDone: number;   // meta del mes (suma de sus clientes) y realizadas de esos clientes
  oldest: { n: string; c: string; d: number }[];
  perClient: { c: string; cos: number; none: number; stock: number; telN: number; telD: number }[];
};

export type SdrIndexRow = {
  key: string; name: string; companies: number; contacts: number; clients: string[];
  cell: string | null;             // líder de su célula (Maestra)
  summary: SdrSummary;
};

export type SdrDashboardResponse = {
  generated: string;
  today: string;
  month?: string;      // mes de las metas, reuniones y llamadas (YYYY-MM; por defecto el de hoy)
  me: { key: string | null; name: string | null; canEditAll?: boolean; canBill?: boolean }; // canBill = ve y marca «Reunión comisionable» // SDR de la sesión (por correo); canEditAll = líder / Ingri
  index: SdrIndexRow[];
  cells: string[];                                         // líderes de célula
  sources: { client: string; syncedAt: string | null }[];  // informes de Pulso ABM leídos
  missing: string[];                                       // clientes activos sin informe de Pulso
  notActive?: string[];                                    // clientes con informe de Pulso pero no activos en la Maestra
  // Valores de SDR en HubSpot que no quedan en una SDR activa (diagnóstico)
  unmatched?: { client: string; raw: string; name: string; why: string; companies: number; contacts: number }[];
  sdr: SdrSlice | null;
  fcReady?: boolean;   // la marca «Reunión comisionable» está disponible
};
