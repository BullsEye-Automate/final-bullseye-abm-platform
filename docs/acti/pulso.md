# ACTI · Pulso ABM por plan (dic-2026)

El socio ve el informe Pulso ABM de su cuenta en `/acti/pulso?vista=<slug>` (menú «Pulso ABM» del portal ACTI), solo con las vistas de su plan.

| Plan | Vistas (por defecto, editables en Red de Negocios → Planes y parámetros) | Contactos |
|---|---|---|
| Freemium | — | — |
| Conecta | Visión ejecutiva, Reuniones | Solo los con reunión, con nombre; el resto por cargo |
| Crece | + Avance en cuentas, Feedback, Peitho, ICP del proyecto | Igual que Conecta |
| Acelera | Todas (también Cuentas objetivo y Voz del mercado) | Todos con nombre (como cliente directo) |

## Cómo funciona

- **Mismo informe, sin copias:** `components/acti/ActiPulso.tsx` usa `RadarReport` del portal con dos props nuevas opcionales (`allowedParts`, `reactOverrides`). Sin ellas `RadarReport` se comporta igual que antes (interno y portal).
- **Datos filtrados en el servidor:** `GET /api/acti/pulso` (cliente de la sesión, plan de `acti_members`) lee el informe guardado, le aplica el feedback en vivo y `sanitizePulsoDataset` (`lib/acti/pulso.ts`): sin avisos internos del sync, mapeo de propiedades ni notas de contactos; sin «Pulso completo» los contactos sin reunión van con su cargo en vez del nombre. El navegador del socio no recibe el link al archivo original. Las vistas internas (Segmentos, Recomendaciones, Inteligencia, Tablas maestras, Anexo) nunca se muestran.
- **Secciones que abren módulos del cliente** se reemplazan por links a los módulos ACTI, que respetan el cupo y las reglas del plan: Wishlist → Buscar cuentas / Mis solicitudes; Completar feedback y Peitho → Reuniones y feedback; ICP vigente → Mi ICP / Mi perfil comercial.
- **Voz del mercado** (Acelera): `GET /api/acti/pulso/voz-mercado` revisa el plan y devuelve el mismo informe del portal. `useVoiceReport` toma la ruta de `VoiceUrlContext` (sin proveedor, la del portal, como siempre).
- **Requisito:** el socio debe estar como Activo en la Maestra y con su informe sincronizado (igual que cualquier cliente). Mientras no haya informe, la vista dice que se está preparando.

Pruebas: `tests/acti/pulso.test.ts`.
