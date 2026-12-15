import Eventos from "@/components/acti/Eventos";

export default function ActiEventosPage() {
  return (
    <div>
      <h1>Eventos y networking</h1>
      <p className="acti-lead">
        Eventos de ACTI, inscripción y ronda de negocios: agenda reuniones 1 a 1 con otros socios. Estas reuniones no consumen el cupo de tu plan.
      </p>
      <Eventos />
    </div>
  );
}
