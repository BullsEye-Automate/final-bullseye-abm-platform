// Modo Demo: pantallas que se pueden abrir con el interruptor encendido. Todas
// muestran solo datos de ejemplo; el resto de la app queda oculta (menú y
// rutas) para que en una reunión no se vea información de ningún cliente.
export const DEMO_ROUTES: { href: string; label: string }[] = [
  { href: "/sdr/dashboard", label: "Dashboard SDR" },
  { href: "/analisis/radar-abm", label: "Pulso ABM" },
  { href: "/analisis/sdr", label: "Análisis SDR" },
  { href: "/oportunidades/peitho", label: "Peitho" },
];

// Solo la ruta exacta: subrutas como /analisis/radar-abm/configuracion leen datos reales
export const isDemoRoute = (pathname: string | null | undefined) =>
  !!pathname && DEMO_ROUTES.some((r) => pathname === r.href || pathname === r.href + "/");
