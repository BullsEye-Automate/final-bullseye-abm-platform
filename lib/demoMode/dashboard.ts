import type { ClientDashboard } from "@/lib/prospectingDashboard";

// Modo Demo: Dashboard de prospección del cliente ficticio (doc «Cliente Demo
// en Pulso ABM»): 140 propuestas, 120 aprobadas (94% de aprobación), 120
// prospectadas, 112 con contactos suficientes y 408 contactos aprobados.
export const DEMO_RANGE_LABEL = "Últimos 6 meses";

export function demoDashboard(): ClientDashboard {
  return {
    mode: "client",
    kpis: {
      recommended_ai: 152,
      proposed: 140,
      client_requested: 6,
      approved: 120,
      rejected: 8,
      approval_rate: 93.75,
      prospected: 120,
      prospected_ok: 112,
      prospected_few: 8,
      auto_contacts: 380,
      avg_auto_per_company: 3.2,
      manual_contacts: 28,
      contacts_approved: 408,
      contacts_with_email: 388,
      contacts_with_phone: 318,
      pending_approval: 4,
      pending_approval_oldest_days: 2,
      pending_prospecting: 0,
      lemlist_errors: 0,
      manual_queue: 2,
      total_active: 120,
    },
    months: [
      { month: "2026-07", proposed: 12, approved: 10, prospected: 8, auto_contacts: 26, manual_contacts: 2 },
      { month: "2026-08", proposed: 20, approved: 17, prospected: 16, auto_contacts: 51, manual_contacts: 3 },
      { month: "2026-09", proposed: 26, approved: 22, prospected: 22, auto_contacts: 70, manual_contacts: 5 },
      { month: "2026-10", proposed: 30, approved: 26, prospected: 26, auto_contacts: 83, manual_contacts: 6 },
      { month: "2026-11", proposed: 28, approved: 25, prospected: 25, auto_contacts: 80, manual_contacts: 6 },
      { month: "2026-12", proposed: 24, approved: 20, prospected: 23, auto_contacts: 70, manual_contacts: 6 },
    ],
    lemlist_errors: [],
    migration_missing: false,
  };
}
