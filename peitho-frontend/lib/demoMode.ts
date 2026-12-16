// Vuelta después de prender o apagar el modo demo (16-12-2026): se vuelve a
// la sección donde estaba el usuario, pero a su página de inicio — una
// reunión o una base de conocimiento de otro cliente no debe quedar a la
// vista al entrar al modo demo. Cualquier otra ruta vuelve al panel.
const SECTIONS = ["/panel-de-control", "/reuniones/futuras", "/reuniones/pasadas", "/base-de-conocimiento"];

export function demoReturnPath(path: string | null | undefined): string {
  if (!path) return "/panel-de-control";
  return SECTIONS.find((s) => path === s || path.startsWith(`${s}/`)) ?? "/panel-de-control";
}
