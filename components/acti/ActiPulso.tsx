"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import RadarReport from "@/components/radar/RadarReport";
import { VoiceUrlContext } from "@/components/radar/useVoiceReport";
import { DEFAULT_CONFIG } from "@/lib/radarAbm/dictionaries";
import { PART_SLUGS, partIndex } from "@/lib/radarAbm/render";
import type { RadarConfig, RadarDataset } from "@/lib/radarAbm/types";

// ACTI · Pulso ABM del socio: el mismo informe del portal, solo con las
// vistas de su plan (/api/acti/pulso arma el informe filtrado). Las secciones
// que en el portal abren módulos del cliente (wishlist, ICP, feedback, Peitho)
// llevan acá a los módulos de ACTI, que respetan el cupo y las reglas del plan.

type Resp = { dataset: RadarDataset | null; config?: RadarConfig; views?: string[]; reason?: "pending"; error?: string };

function Goto({ text, links }: { text: string; links: { href: string; label: string }[] }) {
  return (
    <div className="ra-plain-card" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, justifyContent: "space-between" }}>
      <span style={{ fontSize: 13.5 }}>{text}</span>
      <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {links.map((l) => <Link key={l.href} href={l.href} className="ra-btn pri">{l.label}</Link>)}
      </span>
    </div>
  );
}

const OVERRIDES: Record<string, React.ReactNode> = {
  wishlist: <Goto text="Las empresas que pides y su avance se gestionan en Buscar cuentas y Mis solicitudes, con el cupo de tu plan." links={[{ href: "/acti/buscar", label: "Buscar cuentas" }, { href: "/acti/solicitudes", label: "Mis solicitudes" }]} />,
  "feedback-form": <Goto text="Deja el feedback de cada reunión en Reuniones y feedback." links={[{ href: "/acti/reuniones", label: "Ir a Reuniones y feedback" }]} />,
  peitho: <Goto text="El análisis de Peitho de cada reunión (resumen, dolores, objeciones y próximos pasos) está en Reuniones y feedback." links={[{ href: "/acti/reuniones", label: "Ver reuniones con Peitho" }]} />,
  "icp-vigente": <Goto text="Tu ICP y tus buyer personas se ven y se editan en Mi ICP; tu propuesta de valor, en Mi perfil comercial." links={[{ href: "/acti/icp", label: "Mi ICP" }, { href: "/acti/perfil", label: "Mi perfil comercial" }]} />,
};

export default function ActiPulso({ slug }: { slug: string }) {
  const router = useRouter();
  const [data, setData] = useState<Resp | null>(null);

  useEffect(() => {
    fetch("/api/acti/pulso", { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as Resp;
        setData(r.ok ? j : { dataset: null, error: j.error ?? "No se pudo cargar el informe" });
      })
      .catch(() => setData({ dataset: null, error: "No se pudo cargar el informe" }));
  }, []);

  if (!data) return <div className="acti-card acti-empty">Cargando informe…</div>;
  if (!data.dataset || !data.views?.length) {
    return (
      <div className="acti-card acti-empty">
        <p style={{ margin: "0 0 14px" }}>
          {data.error ?? "Tu informe Pulso ABM se está preparando. Aparecerá aquí apenas comencemos a trabajar tus cuentas."}
        </p>
        <Link href="/acti" className="acti-btn ghost sm">Volver al inicio</Link>
      </div>
    );
  }
  const views = data.views;
  return (
    <VoiceUrlContext.Provider value="/api/acti/pulso/voz-mercado">
      <RadarReport
        dataset={data.dataset}
        config={data.config ?? DEFAULT_CONFIG}
        view={partIndex(views.includes(slug) ? slug : views[0])}
        onView={(v) => router.push(`/acti/pulso?vista=${PART_SLUGS[v]}`, { scroll: false })}
        audience="portal"
        allowedParts={views}
        reactOverrides={OVERRIDES}
      />
    </VoiceUrlContext.Provider>
  );
}
