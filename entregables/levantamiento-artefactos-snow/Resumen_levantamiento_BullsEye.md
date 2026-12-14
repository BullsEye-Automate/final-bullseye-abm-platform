# BullsEye: levantamiento de servicios en Claude y en la plataforma propia

*Diciembre 2026 · revisión en modo solo lectura · el detalle va en el inventario adjunto (hojas «Artefactos Claude» y «Plataforma propia»)*

**Panorama.** BullsEye opera en dos capas:

1. **La plataforma propia**, donde corre el negocio. Está compuesta por:
   - una aplicación Next.js en Vercel, con portal interno y portal de clientes;
   - dos bases Supabase en AWS us-east (la principal: 761 MB, 94 tablas, de ellas una de ~610 mil contactos; y la de Peitho);
   - el backend de Peitho en Railway;
   - 30 tareas programadas;
   - integraciones con HubSpot, Lemlist, Allo, Clay, Google, Anthropic y otros.

   Atiende a 16 clientes activos (32 usuarios cliente) y a unos 35 usuarios internos.
2. **40 artefactos en Claude**, sobre todo documentos de gestión, simuladores, prototipos y tableros de marketing. Ningún servicio a clientes depende de ellos.

## Qué servicios dependen de qué

| Servicio | Plataforma propia | Artefactos Claude |
|---|---|---|
| Prospección para clientes | Centro de prospección, base de contactos, calidad de carga, respuestas de Lemlist | Reporte a un cliente (migrar) |
| Reportería ABM a clientes | Portal de clientes y Pulso ABM | Prototipos ya reemplazados (retirar) |
| Gestión del equipo SDR | Células SDR, Dashboard SDR, asignación, formulario de reuniones, alertas por correo | Prototipo ya reemplazado (retirar) |
| Peitho (producto) | Backend en Railway + base propia + integración en el portal | One-pager, estado y prototipos de diseño |
| Finanzas y facturación | Reuniones a facturar, cobro del mes | Directorio, simulador comercial (migrar) |
| Canal partnership (gremio TI) | Red de Negocios para socios (en construcción) | Calculadoras, MVP, modelo comercial, presentaciones |
| RRHH y gestión interna | Entrenamiento y onboarding de SDR | OKR 2027 (app), compensaciones, notas de reunión, Newsletter |

**Clasificación.**
- **Plataforma (19 componentes):** 9 Mantener, 7 Mejorar, 1 Mejorar urgente, 2 candidatos a migrar a AWS (backend de Peitho y los procesos por lotes).
- **Artefactos (40):** 7 Mantener, 4 Mejorar, 18 Migrar (documentos al repositorio corporativo), 11 Retirar.

## Los 5 riesgos principales

1. **Base de Peitho expuesta (crítico).** 9 tablas sin RLS y con permisos completos para la llave pública, entre ellas las credenciales OAuth de Google, las reuniones (~5.600), los clientes y los ejecutivos. Si esa llave está en el frontend, cualquiera podría leerlas o borrarlas. No se hicieron pruebas de acceso. **Corrección inmediata.**
2. **Concentración de datos personales sin gobierno de datos.**
   - La base de contactos guarda ~610 mil personas con celular y correo, sacadas de los HubSpot de BullsEye y de sus clientes.
   - Peitho guarda grabaciones y transcripciones de reuniones con prospectos.
   - Los artefactos contienen sueldos y datos de terceros.

   No hay política documentada de retención, de base legal ni de atención de derechos, todo relevante para la Ley 21.719.
3. **Secretos y permisos amplios.**
   - ~80 llaves en variables de entorno, sin gestor de secretos ni rotación.
   - Un secreto de webhook está en texto plano en el repositorio.
   - Una cuenta de servicio de Google tiene delegación de dominio, tokens de HubSpot de clientes y una sola llave de servicio con acceso total a la base.
   - Los permisos de la aplicación se definen con listas de correos en variables de entorno.
4. **Separación entre clientes solo en el código.** Una sola base multi-cliente, con aislamiento hecho por la aplicación (no por la base) y sin pruebas automáticas de aislamiento. Un error en una ruta puede exponer datos de un cliente a otro.
5. **Continuidad y límites de la plataforma.**
   - El conocimiento está concentrado en pocas personas, y 35 de los 40 artefactos están en el usuario del CEO.
   - Respaldos y planes de Vercel, Supabase y Railway están sin verificar.
   - Procesos troceados para caber en los 5 minutos de Vercel, con estados guardados en una tabla de caché genérica (también las marcas de facturación).
   - Dependencia de planillas de Google como fuente de verdad.

**Eficiencia.** El costo de IA ya se registra por proceso, área y cliente, y hay cachés para no repetir llamadas. Las mayores ganancias están en mover los procesos por lotes a colas y trabajadores, y en minimizar la base de contactos.

## Dudas abiertas (sin verificar)

- Planes, respaldos (PITR) y administradores de Supabase, Vercel y Railway. También el plan de claude.ai.
- Si la llave pública de Peitho está publicada en su frontend. Código y secretos del backend de Peitho (repositorio aparte, no revisado).
- Existencia de un ambiente de pruebas (staging) separado de producción.
- Clientes o titulares de datos en Europa (GDPR) y en EE.UU./Canadá (marca relacionada).
- Dueño de los artefactos compartidos y quién regenera los tableros de la marca relacionada.
