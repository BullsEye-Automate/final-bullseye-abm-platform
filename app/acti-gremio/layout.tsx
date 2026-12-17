import Link from "next/link";
import "@/components/acti/acti.css";
import PortalLogoutButton from "@/components/portal/PortalLogoutButton";
import { getActiAdmin } from "@/lib/acti/admins";

export const dynamic = "force-dynamic";

// Vista del Administrador ACTI (gremio). El middleware deja entrar aquí solo a
// usuarios con app_metadata.role = "acti_admin"; además se exige la fila activa
// en acti_admins.
export default async function ActiGremioLayout({ children }: { children: React.ReactNode }) {
  const admin = await getActiAdmin();
  return (
    <div className="acti-root">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700&display=swap" rel="stylesheet" />
      {admin ? (
        <div className="acti-main" style={{ minHeight: "100vh" }}>
          <header className="acti-top">
            <div className="acti-who">
              {/* Logo de ACTI: azul en tema claro, blanco en oscuro */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="acti-logo-top acti-logo-on-light" src="/acti/acti-logo.png" alt="ACTI" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="acti-logo-top acti-logo-on-dark" src="/acti/acti-logo-white.png" alt="" aria-hidden="true" />
              <div>
                <b>Red de Negocios</b>
                <small>Administrador ACTI · {admin.name ?? admin.email}</small>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <Link href="/acti-gremio/cuenta" className="acti-btn ghost sm">Mi cuenta</Link>
              <PortalLogoutButton className="acti-btn ghost sm" />
            </div>
          </header>
          <main className="acti-content">{children}</main>
          <footer className="acti-footer">
            <span>ACTI · Red de Negocios — Operado por BullsEye</span>
            <span>bullseye-abm.com</span>
          </footer>
        </div>
      ) : (
        <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
          <div className="acti-card" style={{ maxWidth: 420, textAlign: "center" }}>
            <h1>ACTI · Red de Negocios</h1>
            <p className="acti-muted acti-small" style={{ margin: "8px 0 18px" }}>
              Tu cuenta no tiene acceso activo como administrador ACTI. Contacta al equipo de BullsEye.
            </p>
            <PortalLogoutButton className="acti-btn" />
          </div>
        </div>
      )}
    </div>
  );
}
