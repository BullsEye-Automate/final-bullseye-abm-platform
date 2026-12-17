"use client";

import PeithoWorkspace from "@/components/peitho/app/PeithoWorkspace";

// Modo Demo → Peitho con los datos del cliente "Demo" de Peitho (reuniones
// reales anonimizadas), vía /api/demo/peitho/proxy — solo lectura. Lo usan
// Oportunidades → Peitho y la sección Peitho de Pulso ABM.
export const DEMO_PEITHO_BASE = "/api/demo/peitho/proxy";

export default function DemoPeithoLive() {
  return <PeithoWorkspace base={DEMO_PEITHO_BASE} internal={false} showKnowledgeBase />;
}
