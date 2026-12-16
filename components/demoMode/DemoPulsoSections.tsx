"use client";

import Link from "next/link";
import type { ReactNode } from "react";

// Modo Demo → Pulso ABM: secciones que en la app real leen APIs del cliente
// (wishlist, ICP, feedback, Peitho y voz del mercado) con contenido de
// ejemplo del cliente ficticio. No consultan nada.

const card = "ra-plain-card text-sm";

// Respuestas en las 223 llamadas conectadas del ejemplo
const RESPONSES: [string, number][] = [
  ["Mostró interés / quiere avanzar", 41],
  ["Otro / sin información suficiente", 47],
  ["No es el momento / proyecto postergado", 34],
  ["Dato incorrecto / ya no trabaja ahí", 27],
  ["No es la persona responsable (deriva)", 25],
  ["Lo resuelven con su equipo interno", 18],
  ["Contrato vigente con otro proveedor", 14],
  ["Trabaja con un competidor", 9],
  ["No le interesa (sin motivo)", 6],
  ["Sin presupuesto", 2],
];
const OBJECTIONS: [string, number, string][] = [
  ["No es el momento / proyecto postergado", 34, "Retomar con fecha: suelen reabrir al cerrar el presupuesto del año"],
  ["Lo resuelven con su equipo interno", 18, "Mostrar casos donde el equipo interno se suma al proyecto"],
  ["Contrato vigente con otro proveedor", 14, "Anotar el fin del contrato y volver un trimestre antes"],
  ["Trabaja con un competidor", 9, "Ofrecer una prueba acotada en un proceso distinto"],
];
const PROPOSALS: [string, string, string, number][] = [
  ["Banco Santander Chile", "Chile", "Servicios Financieros", 88],
  ["Ripley", "Chile", "Retail", 84],
  ["Davivienda", "Colombia", "Servicios Financieros", 82],
  ["Mibanco", "Perú", "Servicios Financieros", 79],
  ["Colbún", "Chile", "Minería y Energía", 74],
  ["Celsia", "Colombia", "Minería y Energía", 72],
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

export function demoPulsoOverrides(): Record<string, ReactNode> {
  const totalResp = RESPONSES.reduce((s, r) => s + r[1], 0);
  return {
    wishlist: (
      <div className={card}>
        <p className="mb-3">Empresas que BullsEye propone sumar a la wishlist, con su fit al ICP. El cliente las aprueba o descarta desde su portal.</p>
        <table className="w-full">
          <thead><tr className="text-left text-xs opacity-70"><th className="py-1.5">Empresa</th><th>País</th><th>Industria</th><th className="text-right">Fit ICP</th></tr></thead>
          <tbody>
            {PROPOSALS.map(([n, p, i, f]) => (
              <tr key={n} style={{ borderTop: "1px solid var(--line)" }}>
                <td className="py-1.5 font-medium">{n}</td><td>{p}</td><td>{i}</td><td className="text-right"><b>{f}%</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ),
    "feedback-form": (
      <div className={card}>
        Después de cada reunión el cliente califica en su portal la reunión, si la empresa y el contacto calzan con su ICP, si hubo propuesta y la probabilidad de cierre. Sus respuestas se ven en «Resumen del feedback».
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
