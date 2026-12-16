import { cookies } from "next/headers";

// Selector de cliente global (16-12-2026, pedido explícito del usuario):
// el cliente elegido en el menú lateral (Sidebar → ClientSwitcher) vale para
// todos los módulos (panel de control, reuniones futuras/pasadas, base de
// conocimiento) y queda guardado en una cookie de ESTE navegador — no cambia
// lo que ven otros usuarios. Sin cookie, todo queda como antes ("Todos los
// clientes").
//
// "Modo demo" (/modo-demo, para mostrar Peitho en un webinar): fija el
// cliente "Demo" y además esconde el resto de los clientes en todos los
// selectores, para que al abrir un desplegable no aparezca la lista real de
// clientes. Se prende y apaga con el botón "Demo" junto al logo
// (components/DemoModeToggle → /modo-demo y /modo-demo/salir).
export const SELECTED_CLIENT_COOKIE = "peitho_cliente";
export const DEMO_LOCK_COOKIE = "peitho_modo_demo";
export const SIN_CLIENTE = "sin_cliente";
export const CLIENT_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function getSelectedClientId(): string | undefined {
  const value = cookies().get(SELECTED_CLIENT_COOKIE)?.value;
  return value ? value : undefined;
}

export function isDemoLocked(): boolean {
  return cookies().get(DEMO_LOCK_COOKIE)?.value === "1" && !!getSelectedClientId();
}

// Cliente con el que una página filtra para un admin: en modo demo siempre
// el fijado; si no, el del parámetro ?client_id= (links viejos) o el
// elegido en el menú lateral.
export function effectiveClientId(urlClientId?: string): string | undefined {
  if (isDemoLocked()) return getSelectedClientId();
  return urlClientId || getSelectedClientId();
}
