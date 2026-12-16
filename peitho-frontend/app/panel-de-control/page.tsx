import { fetchMe } from "@/lib/peithoBackend";
import PanelDeControlView from "@/components/PanelDeControlView";
import { effectiveClientId, SIN_CLIENTE } from "@/lib/clientSelection";

// Paso 6 — Panel de control tipo CRM. Ver comentario en
// peitho-backend/src/routes/panel.ts: el funnel y los KPIs se calculan con
// señales que Peitho ya tiene (prediccion_exito, contacto_cargo/industria del
// excel de metas) como proxy de conversión — no hay integración con
// HubSpot todavía, así que no se muestra tasa de conversión real de negocio.
export default async function PanelDeControlPage() {
  const me = await fetchMe();
  if (!me) {
    return <p className="text-sm text-gray-500">Tu cuenta todavía no tiene acceso a Peitho — contacta al administrador.</p>;
  }
  // "Usuario cliente" (role==='client' && clientSubRole==='user', ver
  // migración 032) no tiene acceso al panel de control — mismo criterio que
  // requireFullClientAccess en el backend.
  if (me.role === "client" && me.clientSubRole === "user") {
    return (
      <p className="text-sm text-gray-500">
        Tu cuenta no tiene acceso a esta sección — contacta al administrador de tu empresa.
      </p>
    );
  }
  const isAdmin = me.role === "admin";
  // 16-12-2026: el cliente sale del selector del menú lateral (ver
  // lib/clientSelection.ts). El panel no tiene vista "sin cliente asignado"
  // en el backend, así que esa opción muestra todos los clientes acá.
  const selected = isAdmin ? effectiveClientId() : undefined;
  const clientId = selected && selected !== SIN_CLIENTE ? selected : "";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Panel de control</h1>
        <p className="text-sm text-gray-500 mt-1">
          Funnel de reuniones y predicción de éxito por cargo/industria del contacto.
        </p>
      </div>
      <PanelDeControlView isAdmin={isAdmin} clientId={clientId} />
    </div>
  );
}
