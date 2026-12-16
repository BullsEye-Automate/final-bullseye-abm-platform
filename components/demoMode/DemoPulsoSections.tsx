"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import ClientFeedbackBoard, { type FeedbackMeeting } from "@/components/feedback/ClientFeedbackBoard";
import { demoPulsoDataset, DEMO_CLIENT_NAME } from "@/lib/demoMode/pulso";
import DemoWishlist from "./DemoWishlist";

// Modo Demo → Pulso ABM: secciones que en la app real leen APIs del cliente
// (wishlist, ICP, feedback, Peitho y voz del mercado) con contenido de
// ejemplo del cliente ficticio. No consultan nada.

const card = "ra-plain-card text-sm";

// Respuestas en las 690 llamadas conectadas del ejemplo (8 meses)
const RESPONSES: [string, number][] = [
  ["Mostró interés / quiere avanzar", 175],
  ["No es el momento / proyecto postergado", 140],
  ["No es la persona responsable (deriva)", 105],
  ["Lo resuelven con su equipo interno", 75],
  ["Dato incorrecto / ya no trabaja ahí", 70],
  ["Contrato vigente con otro proveedor", 60],
  ["Trabaja con un competidor", 35],
  ["No le interesa (sin motivo)", 22],
  ["Sin presupuesto", 8],
];
const OBJECTIONS: [string, number, string][] = [
  ["No es el momento / proyecto postergado", 140, "Retomar con fecha: suelen reabrir al cerrar el presupuesto del año"],
  ["Lo resuelven con su equipo interno", 75, "Mostrar casos donde el equipo interno se suma al proyecto"],
  ["Contrato vigente con otro proveedor", 60, "Anotar el fin del contrato y volver un trimestre antes"],
  ["Trabaja con un competidor", 35, "Ofrecer una prueba acotada en un proceso distinto"],
];
function Bars({ rows, total }: { rows: [string, number][]; total: number }) {
  const max = Math.max(...rows.map((r) => r[1]), 1);
  return (
    <div className="space-y-2">
      {rows.map(([l, v]) => (
        <div key={l} className="flex items-center gap-3">
          <div className="w-64 shrink-0 text-xs">{l}</div>
          <div className="flex-1 h-4 rounded-full" style={{ background: "color-mix(in srgb, var(--accent) 10%, transparent)" }}>
            <div className="h-4 rounded-full" style={{ width: `${(v / max) * 100}%`, background: "var(--accent)" }} />
          </div>
          <div className="w-20 shrink-0 text-right text-xs"><b>{v}</b> · {Math.round((v / total) * 100)}%</div>
        </div>
      ))}
    </div>
  );
}

// Ejecutivos comerciales del cliente ficticio (quién tomó la reunión)
const SALES_MANAGERS = ["Andrea Cortés", "Martín Valdés", "Javiera Solís"];

// Reuniones realizadas del ejemplo para «Completar feedback»: las más
// recientes quedan pendientes para abrir el formulario en vivo
function feedbackMeetings(): FeedbackMeeting[] {
  const d = demoPulsoDataset().client;
  const cos = new Map(d.companies.map((c) => [c.id, c.n]));
  return (d.meetings ?? [])
    .filter((m) => m.st === "Realizada")
    .sort((a, b) => (a.fecha! < b.fecha! ? 1 : -1))
    .map((m) => ({
      id: `demo-${m.id}`, empresa: m.emp || cos.get(m.co!) || "", contacto_nombre: m.ctn ?? null, contacto_cargo: m.cargo ?? null,
      fecha_reunion: m.fecha ?? null, realizado: "Sí", feedback_status: m.fbk ? "con_feedback" : "pendiente",
      feedback_token: `demo-${m.id}`, sdr_nombre: m.sdr ?? null,
    }));
}

export function demoPulsoOverrides(): Record<string, ReactNode> {
  const totalResp = RESPONSES.reduce((s, r) => s + r[1], 0);
  return {
    wishlist: (
      <div className="ra-plain-card"><DemoWishlist /></div>
    ),
    "feedback-form": (
      <div className="ra-plain ra-plain-card">
        <ClientFeedbackBoard token="demo" embedded demo={{ client: { id: "__demo__", name: DEMO_CLIENT_NAME, logo_url: null }, meetings: feedbackMeetings(), salesManagers: SALES_MANAGERS }} />
      </div>
    ),
    "icp-vigente": (
      <div className={card}>
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <h4 className="font-semibold mb-1">Perfil de empresa</h4>
            <ul className="list-disc pl-5 space-y-1">
              <li>Empresas grandes y medianas (500+ empleados) de Chile, Perú y Colombia</li>
              <li>Servicios financieros, retail, minería y energía, consumo masivo, seguros, salud y telecomunicaciones</li>
              <li>Proyectos de transformación digital o automatización en curso</li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold mb-1">Buyer persona (3 roles para agendar)</h4>
            <ul className="list-disc pl-5 space-y-1">
              <li>Gerente de TI o CIO</li>
              <li>Gerente o Director de Operaciones</li>
              <li>Gerente de Transformación Digital o Head de Innovación</li>
            </ul>
          </div>
        </div>
      </div>
    ),
    peitho: (
      <div className={card}>
        Peitho graba y analiza cada reunión: necesidad detectada, predicción de éxito y próximos pasos, sin esperar el feedback manual.{" "}
        <Link href="/oportunidades/peitho" className="font-semibold underline">Ver Peitho</Link>
      </div>
    ),
    "voz-llamadas": (
      <div className={card}>
        <p className="mb-3">Qué responden los prospectos en las {totalResp} llamadas conectadas del período.</p>
        <Bars rows={RESPONSES} total={totalResp} />
      </div>
    ),
    objeciones: (
      <div className={card}>
        <table className="w-full">
          <thead><tr className="text-left text-xs opacity-70"><th className="py-1.5">Objeción</th><th className="text-right pr-4">Llamadas</th><th>Cómo la abordamos</th></tr></thead>
          <tbody>
            {OBJECTIONS.map(([o, n, a]) => (
              <tr key={o} style={{ borderTop: "1px solid var(--line)" }}>
                <td className="py-1.5 font-medium">{o}</td><td className="text-right pr-4">{n}</td><td>{a}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ),
  };
}
