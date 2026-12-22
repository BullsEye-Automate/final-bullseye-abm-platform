import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchMeeting, fetchMe, fetchClients, fetchClientExecutives } from "@/lib/peithoBackend";
import ResearchButton from "@/components/ResearchButton";
import ReprocessButton from "@/components/ReprocessButton";
import ReanalyzeButton from "@/components/ReanalyzeButton";
import LinkedinUrlForm from "@/components/LinkedinUrlForm";
import AssignClientForm from "@/components/AssignClientForm";
import MeetingExecutiveSelect from "@/components/MeetingExecutiveSelect";
import ManualContactForm from "@/components/ManualContactForm";
import TentativeMatchReview from "@/components/TentativeMatchReview";
import DeleteMeetingButton from "@/components/DeleteMeetingButton";
import ResyncCalendarButton from "@/components/ResyncCalendarButton";
import RetryBotButton from "@/components/RetryBotButton";
import DetailTabs from "@/components/DetailTabs";
import AnalysisView from "@/components/AnalysisView";
import PreBriefView from "@/components/PreBriefView";
import ShareResearchButton from "@/components/ShareResearchButton";
import ShareAnalysisButton from "@/components/ShareAnalysisButton";
import MeetingVideoPlayer from "@/components/MeetingVideoPlayer";
import CollapsibleSection from "@/components/CollapsibleSection";

const STATUS_LABEL: Record<string, string> = {
  scheduled: "Agendada",
  captured: "Capturada",
  analyzed: "Analizada",
  no_show: "No show",
};

// timeZone explícito — ver el mismo fix en MeetingsTable.tsx (sin esto,
// toLocaleString usa la zona del servidor, no la de Chile).
function formatDate(value: string | null): string {
  if (!value) return "Sin fecha";
  return new Date(value).toLocaleString("es-CL", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Santiago",
  });
}

// Pedido explícito del usuario (17-11-2026): no había forma de ver cuánto
// duró la reunión sin ir al dashboard de Recall (y para reuniones
// capturadas por la extensión de Chrome, ni con eso). Solo disponible
// cuando el audio pasó por Deepgram (ver audio_duration_seconds en
// peithoBackend.ts) — null para reuniones vía Recall, no se muestra nada
// en ese caso en vez de mostrar "0 min" engañoso.
function formatDuration(seconds: number | null | undefined): string | null {
  if (!seconds || seconds <= 0) return null;
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 space-y-3">
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      {children}
    </div>
  );
}

// Paso 5 — "Aprendizaje" y "Propuesta de correo" son pestañas nuevas del
// rediseño que todavía no tienen ninguna función real detrás (a diferencia
// de "Transcripción", que sí muestra transcript_text real). Se deja
// explícito en vez de inventar números/contenido falso en producción.
function PlaceholderTab({ description }: { description: string }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center">
      <p className="text-sm font-medium text-gray-700 mb-1">Próximamente</p>
      <p className="text-sm text-gray-500 max-w-md mx-auto">{description}</p>
    </div>
  );
}

export default async function MeetingDetailPage({ params }: { params: { id: string } }) {
  const [meeting, me] = await Promise.all([fetchMeeting(params.id), fetchMe()]);
  if (!meeting || !me) notFound();
  // Pegar la URL de LinkedIn / corregir datos son acciones internas de
  // BullsEye — el backend ya las restringe a admin (Fase E); acá solo se
  // ocultan para no mostrar botones que a un usuario "client" le van a
  // fallar con 403. "Iniciar research" es la excepción: desde el 23-09-2026
  // también lo puede lanzar un rol "cliente" (con tope de 2 por reunión, ver
  // ResearchButton), porque ahora Peitho se vende directo a sus ejecutivos.
  const isAdmin = me?.role === "admin";
  // GET /clients es admin-only en el backend — solo se pide si hace falta,
  // para no fallar con 403 en la carga de la página de un usuario "client".
  const clients = isAdmin ? await fetchClients() : [];
  // Roster de ejecutivos (23-09-2026) — solo tiene sentido pedirlo si la
  // reunión ya tiene un cliente resuelto (sin client_id no hay roster que
  // ofrecer). Abierto a cualquier rol "client" de esta empresa, no solo
  // admin — GET /clients/:id/executives ya lo permite (ver clients.ts).
  const executives = meeting.client_id ? await fetchClientExecutives(meeting.client_id) : [];

  const analysis = meeting.analysis;
  const preBrief = meeting.pre_brief;

  // Paso 5 — el análisis completo pasa de ser una lista plana de secciones a
  // ser la pestaña "Análisis" dentro de DetailTabs, junto a "Transcripción"
  // (dato real, meeting.transcript_text — Fase H), "Aprendizaje" y
  // "Propuesta de correo" (placeholders, ver PlaceholderTab arriba).
  const analysisTabContent = !analysis ? (
    <p className="text-sm text-gray-500">Todavía no hay análisis generado para esta reunión.</p>
  ) : (
    <div className="space-y-3">
      {isAdmin && (
        <div className="flex justify-end">
          <ShareAnalysisButton meetingId={meeting.id} initialToken={meeting.analysis_share_token ?? null} />
        </div>
      )}
      <AnalysisView analysis={analysis} ejecutivo={meeting.ejecutivo} />
    </div>
  );

  // Panel de participantes sin métricas inventadas (sentiment/tiempo de
  // habla/% de palabra que sí muestra DIIO) — Peitho hoy solo tiene certeza
  // de quién es el ejecutivo y quién la contraparte, no de esas métricas por
  // hablante, así que solo se muestran los nombres reales.
  const transcriptTabContent = (
    <>
      {meeting.video_available && (
        <Section title="Video de la reunión">
          <p className="text-xs text-gray-400 -mt-1">Respaldo disponible por 30 días desde la fecha de la reunión.</p>
          <MeetingVideoPlayer meetingId={meeting.id} />
        </Section>
      )}
      {meeting.transcript_text ? (
        <Section title="Transcripción">
          <div className="flex items-center gap-2 text-xs text-gray-500 pb-3 border-b border-gray-50">
            <span className="font-medium text-gray-700">{meeting.ejecutivo ?? "Ejecutivo"}</span>
            <span>·</span>
            <span className="font-medium text-gray-700">{meeting.contraparte ?? "Contraparte"}</span>
          </div>
          <pre className="whitespace-pre-wrap text-sm text-gray-700 font-sans max-h-[600px] overflow-y-auto">
            {meeting.transcript_text}
          </pre>
        </Section>
      ) : (
        <p className="text-sm text-gray-500">Todavía no hay transcripción disponible para esta reunión.</p>
      )}
    </>
  );

  const aprendizajeTabContent = (
    <PlaceholderTab description="Esta sección todavía no está construida — no se muestran datos hasta que Peitho la genere de verdad." />
  );

  const propuestaCorreoTabContent = (
    <PlaceholderTab description="Generación de propuesta de correo de seguimiento — todavía no implementada." />
  );

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link href="/reuniones/futuras" className="text-xs text-gray-500 hover:text-gray-700">
            ← Reuniones
          </Link>
          <h1 className="text-xl font-semibold text-gray-900 mt-2">
            {meeting.contacto_nombre ?? meeting.contraparte ?? "Reunión"}
            {/* Pedido explícito del usuario (06-11-2026): nunca mostrar el
                dominio crudo (empresa_contraparte) como nombre de empresa —
                solo el nombre real del excel/formulario (empresa_nombre). */}
            {meeting.empresa_nombre ? ` — ${meeting.empresa_nombre}` : ""}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {formatDate(meeting.start_time)} · {meeting.ejecutivo ?? "—"} ·{" "}
            {STATUS_LABEL[meeting.status] ?? meeting.status}
            {formatDuration(meeting.audio_duration_seconds) ? ` · ${formatDuration(meeting.audio_duration_seconds)}` : ""}
          </p>
        </div>
        <div className="flex items-start gap-2">
          {isAdmin && meeting.recall_bot_available && (
            <ReprocessButton meetingId={meeting.id} status={meeting.status} />
          )}
          {isAdmin && meeting.status === "analyzed" && meeting.transcript_text && (
            <ReanalyzeButton meetingId={meeting.id} updatedAt={meeting.updated_at} />
          )}
          <ResearchButton
            meetingId={meeting.id}
            initialStatus={meeting.pre_brief_status}
            researchRunCount={meeting.research_run_count}
            isClient={!isAdmin}
            soloInforme={!!meeting.pre_brief?.solo_informe}
          />
          {isAdmin && meeting.status !== "analyzed" && <RetryBotButton meetingId={meeting.id} />}
          {isAdmin && meeting.is_bot_invite && <ResyncCalendarButton meetingId={meeting.id} />}
          {isAdmin && <DeleteMeetingButton meetingId={meeting.id} />}
        </div>
      </div>

      {/* Siempre visible (no solo cuando hay match del excel) — el formulario de
          LinkedIn de abajo debe estar disponible aunque esta reunión no haya
          hecho match todavía. */}
      <Section title="Ficha del contacto">
          {isAdmin && meeting.contacto_match_status === "tentative" && meeting.contacto_match_candidates && (
            <TentativeMatchReview meetingId={meeting.id} candidates={meeting.contacto_match_candidates} />
          )}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs font-medium text-gray-500">Nombre</p>
              <p className="text-gray-700">{meeting.contacto_nombre ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Cargo</p>
              <p className="text-gray-700">{meeting.contacto_cargo ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Industria</p>
              <p className="text-gray-700">{meeting.contacto_industria ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Empresa</p>
              <p className="text-gray-700">{meeting.empresa_nombre ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Cliente BullsEye</p>
              <p className="text-gray-700">{meeting.cliente_bullseye ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-500">Ejecutivo (cliente)</p>
              <p className="text-gray-700">
                {meeting.client_executive_name ?? meeting.cliente_sales_manager ?? "—"}
              </p>
            </div>
            {isAdmin && (
              <div>
                <p className="text-xs font-medium text-gray-500">ID de grabación</p>
                <p className="text-gray-700 font-mono text-xs">{meeting.recall_bot_id ?? "—"}</p>
              </div>
            )}
          </div>
          <p className="text-xs text-gray-400 pt-1">
            Datos tomados del excel de metas — si algo falta, es porque esta reunión no hizo match ahí todavía.
          </p>
        {meeting.client_id && (
          <MeetingExecutiveSelect
            meetingId={meeting.id}
            executives={executives}
            initialExecutiveId={meeting.client_executive_id}
            initialExtraIds={meeting.extra_executive_ids ?? []}
          />
        )}
        {isAdmin && <LinkedinUrlForm meetingId={meeting.id} initialUrl={meeting.contacto_linkedin_url} />}
        {isAdmin && (
          <AssignClientForm meetingId={meeting.id} clients={clients} initialClientId={meeting.client_id} />
        )}
        {isAdmin && (
          <ManualContactForm
            meetingId={meeting.id}
            initial={{
              contacto_nombre: meeting.contacto_nombre,
              contacto_cargo: meeting.contacto_cargo,
              contacto_industria: meeting.contacto_industria,
              empresa_nombre: meeting.empresa_nombre,
              cliente_sales_manager: meeting.cliente_sales_manager,
            }}
          />
        )}
      </Section>

      {/* Participantes reales de la llamada (nombre por diarización de
          Recall) — solo con transcript nativo de Recall, nunca con el flujo
          viejo de la extensión de Chrome. El primero (más palabras) es quien
          el backend detectó como `ejecutivo` — reemplaza depender de quién
          organizó el evento en el calendario, que puede no ser quien
          realmente participa de la llamada. */}
      {meeting.participantes && meeting.participantes.length > 0 && (
        <Section title="Participantes de la llamada">
          <div className="space-y-2.5">
            {(() => {
              const total = meeting.participantes!.reduce((sum, p) => sum + p.palabras, 0);
              return meeting.participantes!.map((p, i) => {
                const pct = total > 0 ? Math.round((p.palabras / total) * 100) : 0;
                return (
                  <div key={p.nombre} className="flex items-center gap-3 text-sm">
                    <span className="w-44 shrink-0 truncate text-gray-700">
                      {p.nombre}
                      {i === 0 && (
                        <span
                          className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded"
                          style={{ background: "rgba(98,224,216,0.15)", color: "#251762" }}
                        >
                          Ejecutivo detectado
                        </span>
                      )}
                    </span>
                    <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "#251762" }} />
                    </div>
                    <span className="w-10 shrink-0 text-right text-xs text-gray-400">{pct}%</span>
                  </div>
                );
              });
            })()}
          </div>
          <p className="text-xs text-gray-400 pt-1">
            Detectado automáticamente por quién habla más en la grabación — no depende de quién organizó el
            evento en el calendario.
          </p>
        </Section>
      )}

      {preBrief && (
        <CollapsibleSection label="research" defaultOpen={!analysis}>
          <div className="space-y-3">
            {isAdmin && (
              <div className="flex justify-end">
                <ShareResearchButton meetingId={meeting.id} initialToken={meeting.research_share_token ?? null} />
              </div>
            )}
            <PreBriefView preBrief={preBrief} />
          </div>
        </CollapsibleSection>
      )}

      {meeting.pre_brief_status === "failed" && (
        <div className="bg-white rounded-2xl border border-red-100 shadow-sm p-4">
          <p className="text-sm text-red-600">El research falló — intenta de nuevo con el botón de arriba.</p>
        </div>
      )}

      {meeting.status === "no_show" ? (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
          <p className="text-sm text-gray-500">
            {
              // Motivo real de Claude (reunión detectada como no válida pese a
              // tener grabación/transcripción — ver reunion_valida en
              // postMeetingAnalysis.ts) si existe; si no, es el caso más común
              // de transcripción vacía (probable no-show real del prospecto).
              analysis?.reunion_valida?.motivo ??
                "No se detectó conversación en la grabación — probablemente el prospecto no llegó a la cita."
            }
          </p>
        </div>
      ) : !analysis && !meeting.transcript_text ? (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
          <p className="text-sm text-gray-500">
            {`Todavía no hay análisis para esta reunión (estado actual: ${
              STATUS_LABEL[meeting.status] ?? meeting.status
            }). El análisis se genera automáticamente cuando termina de grabarse la llamada.`}
          </p>
        </div>
      ) : (
        <DetailTabs
          tabs={[
            { key: "analisis", label: "Análisis", content: analysisTabContent },
            { key: "transcripcion", label: "Transcripción", content: transcriptTabContent },
            { key: "aprendizaje", label: "Aprendizaje", content: aprendizajeTabContent },
            { key: "propuesta-correo", label: "Propuesta de correo", content: propuestaCorreoTabContent },
          ]}
        />
      )}
    </div>
  );
}
