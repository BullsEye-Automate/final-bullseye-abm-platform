"use client";

import { usePathname } from "next/navigation";
import { demoReturnPath } from "@/lib/demoMode";

// Botón "Modo demo" junto al logo (16-12-2026, pedido explícito del usuario):
// prende o apaga el modo demo sin tener que escribir /modo-demo. Es un link
// normal (no navegación del lado del cliente) para que la cookie se guarde y
// todas las páginas se vuelvan a cargar con el cliente correcto.
export default function DemoModeToggle({ active }: { active: boolean }) {
  const pathname = usePathname();
  const volver = encodeURIComponent(demoReturnPath(pathname));
  const href = active ? `/modo-demo/salir?volver=${volver}` : `/modo-demo?volver=${volver}`;

  return (
    <a
      href={href}
      role="switch"
      aria-checked={active}
      title={active ? "Apagar el modo demo" : "Prender el modo demo"}
      className="ml-auto flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-semibold leading-none transition"
      style={
        active
          ? { background: "#251762", borderColor: "#251762", color: "#FFFFFF" }
          : { background: "#FFFFFF", borderColor: "#E3E0EC", color: "#635C79" }
      }
    >
      <span
        className="relative inline-block h-[12px] w-[22px] rounded-full transition"
        style={{ background: active ? "#8B7BE0" : "#E3E0EC" }}
        aria-hidden="true"
      >
        <span
          className="absolute top-[2px] h-[8px] w-[8px] rounded-full bg-white transition-all"
          style={{ left: active ? "12px" : "2px" }}
        />
      </span>
      Demo
    </a>
  );
}
