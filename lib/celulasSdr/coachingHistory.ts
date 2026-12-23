// Historial de Score y coaching (22-dic-2026, pedido de Ingri: Tati compartió
// las planillas «Feedback SDR_Nuevo_Nicolle.xlsx» y «Feedback SDR_Nuevo_Vane.xlsx»
// para que el panel parta con lo que ya se evaluó). Se carga una sola vez
// (`coaching:historial:v1` en allo_response_cache) con ids fijos (`h-…` /
// `hs-…`): si alguien edita o borra una, no vuelve. Las grabaciones de esas
// planillas eran rutas del computador de Tati («C:\Users\…»), no se copian.
// El SDR viene como lo escribió Tati (nombre corto); la vista lo resuelve
// contra la Maestra al importar. Sin nombres de prospectos (no van al
// repositorio): el nombre queda en la planilla original de Tati.

export type HistReview = {
  id: string;
  callId?: string;          // llamada de Allo (la revisión queda como `c-<callId>`)
  alloScore?: number;
  sdr: string;              // nombre como está en la planilla
  leader: string;
  client: string | null;
  callDate: string | null;  // YYYY-MM-DD
  evalDate: string;
  prospect: string | null;
  callType: string | null;
  result: string | null;
  strengths: string | null;
  improve: string | null;
  feedbackDate: string | null; // null = sin feedback registrado
  agreements: { text: string; due?: string }[];
  comment: string | null;
};
export type HistSession = { id: string; sdr: string; date: string; time: string | null };

const NIC = "Nicolle Nazar";
const VAN = "Vanessa Abarzua";
const FRIO = "Llamada en frío";
const JAQUE_SEM = "Semana evaluada: 7 al 11 dic. Lo mejor: calidad de la comunicación. Lo bajo: discovery y contexto. Puntaje general: 63/100.";
const PAME_SEM = "Semana evaluada: 14 al 18 dic. Lo mejor: comunicación y calidad. Lo bajo: discovery y propuesta de valor. Puntaje general: 59/100.";
const MABEL_SEM = "Semana evaluada: 7 al 11 dic. Lo mejor: permiso (4/5) y calidad de la comunicación (4/5). Lo bajo: contexto (2/5) y propuesta de valor y relevancia (2/5). Puntaje general: 57/100.";

export const HIST_REVIEWS: HistReview[] = [
  // ── Planilla de Nicolle ──
  {
    id: "h-n01", sdr: "Brisa", leader: NIC, client: "Simplex", callDate: "2026-10-15", evalDate: "2026-10-16", prospect: null,
    callType: FRIO, result: "Reunión agendada",
    strengths: "Concretaste una reunión con fecha, hora y canal, y confirmaste su correo. También preguntaste qué CRM utilizan y obtuviste información sobre herramientas distintas según el segmento.",
    improve: "Pregunta cómo producen hoy las piezas gráficas para sus campañas y qué les gustaría mejorar de ese proceso. Usa su respuesta para adaptar la invitación a la demo, en lugar de asumir que aumentar la cantidad de piezas es relevante para su contexto.",
    feedbackDate: "2026-10-16",
    agreements: [{ text: "Agregar la pregunta de cargo y empresa en la primera parte de la llamada. Más que preguntar el CRM, decir que en general las empresas de su rubro trabajan con Salesforce y HubSpot: da pie a la respuesta sin ser tan invasivo.", due: "2026-10-30" }],
    comment: null,
  },
  {
    id: "h-n02", sdr: "Brisa", leader: NIC, client: "Simplex", callDate: "2026-10-15", evalDate: "2026-10-16", prospect: null,
    callType: FRIO, result: "Seguimiento pactado",
    strengths: "Reconociste que la prospecta debía entrar a una reunión y no insististe en continuar la conversación. Acordaste enviarle información por correo.",
    improve: "Después de aceptar enviar la información, pregunta si prefiere proponerte una hora por correo o si pueden dejar acordado un momento concreto para llamarla. Procura confirmar brevemente que pudo entender tu presentación, especialmente después de que indicó que se te escuchaba mal.",
    feedbackDate: "2026-10-16", agreements: [], comment: null,
  },
  {
    id: "h-n03", sdr: "Pamela", leader: NIC, client: "Apply Digital", callDate: "2026-10-15", evalDate: "2026-10-16", prospect: null,
    callType: FRIO, result: "Seguimiento pactado", strengths: null,
    improve: "- Bajar la velocidad de la comunicación.\n- Confirmar el correo más que pedirlo.",
    feedbackDate: "2026-10-16", agreements: [{ text: "Confirmar el correo." }], comment: null,
  },
  {
    id: "h-n04", sdr: "Pamela", leader: NIC, client: "Apply Digital", callDate: "2026-10-15", evalDate: "2026-10-16", prospect: null,
    callType: FRIO, result: "Seguimiento pactado", strengths: null,
    improve: "- Preguntar cargo y empresa.\n- Escucha activa.\n- Mejorar el contexto.",
    feedbackDate: "2026-10-16", agreements: [{ text: "Confirmar con quién se habla. Escucha activa." }], comment: null,
  },
  {
    id: "h-n05", sdr: "Pamela", leader: NIC, client: "Vigatec", callDate: "2026-10-15", evalDate: "2026-10-16", prospect: null,
    callType: null, result: "Otro",
    strengths: "Preguntó por la solución de control de asistencia y agradeció la aclaración de la prospecta cuando supo que ya no trabajaba en esa empresa. Cerró la conversación de manera cordial.",
    improve: "- Después de presentarse, confirmar cargo y empresa.\n- Si el prospecto dice que va manejando o no escucha bien, detener el pitch y consultar si desea acordar otro momento.",
    feedbackDate: "2026-10-16", agreements: [{ text: "Confirmar con quién se habla. Escucha activa." }], comment: null,
  },
  {
    id: "h-n06", sdr: "Pamela", leader: NIC, client: "Vigatec", callDate: "2026-10-15", evalDate: "2026-10-16", prospect: null,
    callType: FRIO, result: "Seguimiento pactado", strengths: null, improve: null,
    feedbackDate: "2026-10-16", agreements: [], comment: "En la planilla figura con feedback entregado, sin detalle ni fecha.",
  },
  {
    id: "h-n07", sdr: "Pamela", leader: NIC, client: "Apply Digital", callDate: "2026-11-10", evalDate: "2026-11-11",
    prospect: null,
    callType: FRIO, result: "Sin interés",
    strengths: "- Se presenta de manera correcta.\n- Confirma en algunos casos cargo y empresa.\n- No se siente nerviosa en la llamada.\n- Expresa con claridad qué hace Apply.",
    improve: "- Mejorar la sonrisa telefónica.\n- No dejar tantos tiempos muertos.\n- Al quedar con la acción de enviar un correo, dejar claro el paso siguiente: día y hora de llamada para saber qué le pareció la información.\n- Cuando alguien ya no está en el cargo pero sigue en la empresa, preguntar si nos puede facilitar el nombre de la persona encargada.",
    feedbackDate: "2026-11-11",
    agreements: [{ text: "Nuevo feedback la semana 16: revisar nuevas grabaciones y confirmar si se realizaron los cambios." }], comment: "Revisión de 5 llamadas.",
  },
  {
    id: "h-n08", sdr: "Eduardo", leader: NIC, client: "Simplex", callDate: "2026-11-11", evalDate: "2026-11-12",
    prospect: null,
    callType: FRIO, result: "Seguimiento pactado", strengths: null, improve: null, feedbackDate: null, agreements: [],
    comment: "Revisión de 4 llamadas (Simplex y Vigatec, 10 al 12 nov). En la planilla no quedaron fortalezas ni feedback.",
  },
  {
    id: "h-n09", sdr: "Ignacio", leader: NIC, client: "Simplex", callDate: "2026-11-26", evalDate: "2026-11-26", prospect: null,
    callType: FRIO, result: null,
    strengths: "- Buena presentación.\n- Confirma cargo y empresa.\n- Confirma disponibilidad.\n- Cierre concreto.\n- Pregunta cómo lo están haciendo hoy.",
    improve: "- Preguntar cómo lo hacen hoy.\n- Preguntar quién decide cuando la persona comenta que no es quien decide.",
    feedbackDate: "2026-11-26", agreements: [{ text: "Estar más pendiente de preguntar y no solo entregar el diálogo." }], comment: "Llamadas del 23 y 26 nov.",
  },
  {
    id: "h-n10", sdr: "Ignacio", leader: NIC, client: "KI", callDate: "2026-11-26", evalDate: "2026-11-26", prospect: null,
    callType: FRIO, result: null,
    strengths: "- Buena presentación.\n- Confirma cargo y empresa.",
    improve: "- Preguntar cómo lo hacen hoy.\n- Escucha activa.\n- Si no tiene tiempo, reconocerlo y ofrecer llamar otro día en concreto.",
    feedbackDate: "2026-11-26", agreements: [], comment: "Llamadas del 23 y 26 nov.",
  },
  {
    id: "h-n11", sdr: "David", leader: NIC, client: "KI", callDate: "2026-11-27", evalDate: "2026-12-02", prospect: null,
    callType: FRIO, result: null,
    strengths: "- Buena presentación, confirma cargo y empresa.\n- Presentación correcta, tono cordial.",
    improve: "- Falta contexto: preguntar cómo lo hacen hoy.\n- Preguntar la proyección para 2027 y qué problemáticas tuvieron en los proyectos de 2026.",
    feedbackDate: "2026-12-02", agreements: [], comment: "Llamadas del 23 y 27 nov.",
  },
  // ── Planilla de Vanessa ──
  {
    id: "h-v01", sdr: "Raquel", leader: VAN, client: "Coderslab", callDate: "2026-10-19", evalDate: "2026-10-20", prospect: null,
    callType: FRIO, result: null,
    strengths: "- Presentación breve y un motivo concreto para llamar.\n- Aceptó la petición de la prospecta de recibir información por WhatsApp sin presionarla para agendar.",
    improve: "El discovery quedó limitado a preguntar si el trabajo se hace internamente o con un partner; cuando la prospecta dijo que tienen «de todo un poco», no hubo una pregunta de seguimiento para entender esa combinación o detectar un desafío concreto.",
    feedbackDate: "2026-10-20", agreements: [], comment: null,
  },
  {
    id: "h-v02", sdr: "Matias", leader: VAN, client: "Coderslab", callDate: "2026-11-20", evalDate: "2026-11-23", prospect: null,
    callType: FRIO, result: null,
    strengths: "Buen tono, se siente seguro, manejo correcto de la presentación, da confianza. Score 63 promedio.",
    improve: "- Entregar fecha y hora para el seguimiento del correo.\n- Hacer un par de preguntas de cómo lo hacen hoy y sus desafíos para 2027.",
    feedbackDate: "2026-11-23", agreements: [], comment: null,
  },
  {
    id: "h-v03", sdr: "Matias", leader: VAN, client: "Noventiq", callDate: "2026-11-23", evalDate: "2026-11-23", prospect: null,
    callType: FRIO, result: null, strengths: "Buen tono.",
    improve: "- Falta un poco de manejo de la propuesta de valor (son las primeras llamadas).\n- Falta explorar un poco con preguntas.\n- Escucha activa.",
    feedbackDate: "2026-11-23", agreements: [], comment: null,
  },
  {
    id: "h-v04", sdr: "Jacqueline", leader: VAN, client: "Acid Labs", callDate: "2026-12-10", evalDate: "2026-12-18", prospect: null,
    callType: "Seguimiento", result: "Seguimiento pactado",
    strengths: "- Se acuerda seguimiento.\n- Se pregunta el horario.",
    improve: "- Descripción breve y preguntar qué área o necesidad quiere abordar.\n- Consultar cómo trabaja.\n- Qué perfil debería participar.\n- Confirmar el día concreto del seguimiento.",
    feedbackDate: "2026-12-18", agreements: [{ text: "Realizar un par de preguntas para entender cómo lo hacen hoy o cuáles son sus desafíos." }], comment: JAQUE_SEM,
  },
  {
    id: "h-v05", sdr: "Jacqueline", leader: VAN, client: "GTalent", callDate: "2026-12-07", evalDate: "2026-12-18", prospect: null,
    callType: null, result: "Reunión agendada",
    strengths: "- Concretaste fecha y hora para la reunión.\n- Entendiste lo que explicó sobre la diferencia entre chatbots y agentes que participan en procesos.",
    improve: "- No aclaró qué procesos o iniciativas de Microsoft Fabric u orquestación de agentes tiene el prospecto en mente.\n- El corte se sintió muy repentino.",
    feedbackDate: "2026-12-18", agreements: [{ text: "Mejorar el cierre para que se sienta más cordial." }], comment: JAQUE_SEM,
  },
  {
    id: "h-v06", sdr: "Mabel", leader: VAN, client: "Crossnet", callDate: "2026-12-09", evalDate: "2026-12-18", prospect: null,
    callType: null, result: "Seguimiento pactado",
    strengths: "- Ofreciste la opción de reunirse al escuchar que el prospecto no estaría en Bogotá y propusiste una alternativa virtual.\n- Seguimiento concreto para revisar su agenda.",
    improve: "- Antes de proponer la reunión virtual, podrías haber explorado brevemente qué aspecto del desayuno o del tema de la industria sería relevante para el prospecto.\n- Eso habría ayudado a establecer si había un motivo concreto para continuar la conversación.",
    feedbackDate: "2026-12-18", agreements: [{ text: "Explorar con un par de preguntas." }], comment: MABEL_SEM,
  },
  {
    id: "h-v07", sdr: "Mabel", leader: VAN, client: "Nisum", callDate: "2026-12-10", evalDate: "2026-12-18", prospect: null,
    callType: null, result: "Seguimiento pactado",
    strengths: "Escuchaste la limitación de agenda, no presionaste y acordaste enviar información para que la prospecta pudiera revisar su disponibilidad. Se quedó en el acuerdo de que la prospecta respondería.",
    improve: "Explorar qué implican los cambios de recursos tecnológicos que mencionó la prospecta y qué relación podrían tener con privacidad y consentimiento.",
    feedbackDate: "2026-12-18", agreements: [{ text: "Realizar preguntas para sondear." }], comment: `${MABEL_SEM} En la planilla el cliente dice Nisum; la grabación estaba en la carpeta SR Soluciones.`,
  },
  // ── Agregadas por Tati el 23-12-2026 (planilla de Nicolle, pestañas Pame e Ivo) ──
  {
    id: "h-n12", callId: "cll-17B32A38A874B550EF96B8C8B9C5DE33ED04CF5A", alloScore: 47, sdr: "Pamela", leader: NIC, client: "Simplex",
    callDate: "2026-12-18", evalDate: "2026-12-23", prospect: null, callType: FRIO, result: "Seguimiento pactado",
    strengths: "- Enviarás el material solicitado y pediste confirmación de recepción.\n- Quedó un próximo paso concreto por correo.",
    improve: "- Indagar brevemente cuándo tendría sentido volver a conversar.\n- Preguntar si hay un ciclo o fecha futura en que revisen nuevas iniciativas.\n- Si hay fecha, acordar el siguiente contacto.",
    feedbackDate: "2026-12-23", agreements: [{ text: "Preguntar cuándo se puede volver a llamar para retomar." }], comment: PAME_SEM,
  },
  {
    id: "h-n13", callId: "cll-17AE01A601F1EEF5E1D7DA17DA2EEB91155A5768", alloScore: 56, sdr: "Pamela", leader: NIC, client: "SR Soluciones",
    callDate: "2026-12-14", evalDate: "2026-12-23", prospect: null, callType: FRIO, result: "Seguimiento pactado",
    strengths: "- Siguiente paso concreto.\n- Acuerdo de enviar información por correo.\n- Preguntaste por una nueva conexión.",
    improve: "- Una pregunta inicial sobre su relación con los proyectos habría ayudado a orientar la conversación antes de presentar los servicios.\n- Preguntar si el prospecto participa en la canalización de requerimientos o si puede indicar cómo contactar a esa gerencia.\n- Falta acordar cuándo sería razonable retomar el contacto.",
    feedbackDate: "2026-12-23",
    agreements: [{ text: "No dejar espacios en blanco. Escucha activa." }, { text: "Role play: considerar juntarse con el equipo completo para revisar la propuesta de valor, los términos más comunes escuchados y aclarar términos." }],
    comment: PAME_SEM,
  },
  {
    id: "h-n14", callId: "cll-17B1C0F45FB344E21A77B241DEDDCCB2F324A813", alloScore: 55, sdr: "Pamela", leader: NIC, client: "CCCH",
    callDate: "2026-12-17", evalDate: "2026-12-23", prospect: null, callType: FRIO, result: "Seguimiento pactado",
    strengths: "- Paso concreto por correo con confirmación de respuesta en 1-2 días.\n- Respetaste la disponibilidad de la prospecta.",
    improve: "- Sondear brechas y criterios de cambio.\n- Preguntas de seguimiento antes de proponer la reunión, por ejemplo: «¿Qué aspectos les funcionan bien y cuáles les gustaría mejorar de ese servicio?», para conectar la propuesta con una brecha real.",
    feedbackDate: "2026-12-23", agreements: [{ text: "Realizar preguntas para entender mejor lo que le pueda faltar para ingresar." }], comment: PAME_SEM,
  },
  {
    id: "h-n15", sdr: "Ivo", leader: NIC, client: "TD Synnex", callDate: "2026-12-18", evalDate: "2026-12-23", prospect: null,
    callType: FRIO, result: null,
    strengths: "- Muy buena presentación y explicación de la llamada.\n- Muy profesional. Se comprende perfecto.",
    improve: null, feedbackDate: null, agreements: [],
    comment: "Semana evaluada: 14 al 18 dic. Lo mejor: calidad de la comunicación (4/5). Lo bajo: discovery (2/5) y propuesta de valor (2/5). Puntaje general: 63/100. La llamada no se encontró en Allo.",
  },
];

// Pestañas «Calendario» de las dos planillas.
export const HIST_SESSIONS: HistSession[] = [
  { id: "hs-v1", sdr: "Jacqueline", date: "2026-12-18", time: "17:00" },
  { id: "hs-v2", sdr: "Mabel", date: "2026-12-18", time: "17:30" },
  { id: "hs-n1", sdr: "Pamela", date: "2026-12-22", time: "17:00" },
  { id: "hs-n2", sdr: "Ivo", date: "2026-12-22", time: "17:30" },
  { id: "hs-n3", sdr: "María José", date: "2026-12-24", time: null },
  { id: "hs-n4", sdr: "Sandra", date: "2026-12-24", time: null },
];

// Lo que ya se importó con la primera versión (marca sin lista de ids).
export const HIST_V1_IDS = [
  ...["n01", "n02", "n03", "n04", "n05", "n06", "n07", "n08", "n09", "n10", "n11", "v01", "v02", "v03", "v04", "v05", "v06", "v07"].map((x) => `h-${x}`),
  "hs-v1", "hs-v2", "hs-n1", "hs-n2", "hs-n3", "hs-n4",
];
export const histReviewId = (h: HistReview) => (h.callId ? `c-${h.callId}` : h.id);
