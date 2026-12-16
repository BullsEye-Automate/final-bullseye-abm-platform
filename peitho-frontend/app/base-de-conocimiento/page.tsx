import Link from "next/link";
import { redirect } from "next/navigation";
import { fetchClients, fetchMe } from "@/lib/peithoBackend";
import SyncMaestraButton from "@/components/SyncMaestraButton";
import { effectiveClientId } from "@/lib/clientSelection";

// Un usuario "client" solo tiene un cliente propio — se lo manda directo a
// su base de conocimiento en vez de mostrarle este listado (que además es
// admin-only en el backend). Fase E.
export default async function BaseDeConocimientoPage() {
  const me = await fetchMe();
  if (!me) {
    return <p className="text-sm text-gray-500">Tu cuenta todavía no tiene acceso a Peitho — contacta al administrador.</p>;
  }
  if (me.role === "client") {
    // "Usuario cliente" (clientSubRole==='user', ver migración 032) no tiene
    // acceso a la base de conocimiento — mismo criterio que
    // requireFullClientAccess en el backend (que ya devuelve 404 acá).
    if (me.clientSubRole === "user") {
      return (
        <p className="text-sm text-gray-500">
          Tu cuenta no tiene acceso a esta sección — contacta al administrador de tu empresa.
        </p>
      );
    }
    if (me.clientId) redirect(`/base-de-conocimiento/${me.clientId}`);
    return (
      <p className="text-sm text-gray-500">
        Tu cuenta todavía no tiene un cliente asociado — contacta al administrador.
      </p>
    );
  }

  const clients = await fetchClients(true);
  // 16-12-2026: si hay un cliente elegido en el menú lateral, se abre
  // directo su base de conocimiento (mismo criterio que el resto de los
  // módulos). Solo si es el id representativo de su grupo — si no, se
  // queda en el listado para no caer en un 404.
  const selected = effectiveClientId();
  if (selected && clients.some((c) => c.id === selected)) {
    redirect(`/base-de-conocimiento/${selected}`);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Base de conocimiento</h1>
          <p className="text-sm text-gray-500 mt-1">
            Documentación por cliente (ICP, buyer persona, propuesta de valor, casos de éxito, presentaciones) que
            Peitho usa para preparar el research y el análisis de reuniones.
          </p>
        </div>
        <SyncMaestraButton />
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm">
        {clients.length === 0 ? (
          <p className="text-sm text-gray-500 p-6">
            Todavía no hay clientes registrados. Se crean solos cuando una reunión hace match con el excel de metas,
            o al sincronizar con la maestra de clientes (botón arriba) — ya no se pueden agregar a mano, para que
            siempre queden vinculados a su ID de la maestra.
          </p>
        ) : (
          <ul className="divide-y divide-gray-50">
            {clients.map((client) => (
              <li key={client.id}>
                <Link
                  href={`/base-de-conocimiento/${client.id}`}
                  className="flex items-center justify-between px-6 py-4 hover:bg-gray-50 transition"
                >
                  <span className="text-sm font-medium text-gray-900">{client.name}</span>
                  <span className="text-xs text-gray-500">
                    {client.documentos} {client.documentos === 1 ? "documento" : "documentos"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
