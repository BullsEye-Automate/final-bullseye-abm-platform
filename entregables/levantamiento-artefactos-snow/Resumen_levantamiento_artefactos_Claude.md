# Artefactos de BullsEye en Claude: resumen del levantamiento

*Diciembre 2026 · 40 artefactos revisados en modo solo lectura · el detalle va en el inventario adjunto (una fila por artefacto)*

**Conclusión principal.** La operación con datos de clientes (prospección, CRM, reportería a clientes, Peitho) **no corre en artefactos de Claude**: corre en la plataforma propia de BullsEye (Next.js en Vercel + Supabase + backend en Railway), que queda fuera de este inventario. En Claude hay sobre todo documentos de gestión, simuladores, prototipos y dos tableros de marketing. Solo 3 artefactos guardan datos propios (OKR 2027, Newsletter y un lienzo de diseño). Ninguno tiene credenciales en el código.

## Qué servicios dependen de qué artefactos

| Servicio / área | Artefactos | Clasificación |
|---|---|---|
| Gestión estratégica y directorio | OKR 2027 (app con BD), Compromisos 2027, Simulador comercial 2027, Directorio sep-2026, tendencias ABM | 1 Mejorar · 4 Migrar |
| RRHH y compensaciones | Propuesta salarial 2027, calculadoras y simuladores de bono, propuestas del rol Líder de Célula (×2), simulador de comisiones | 2 Mantener · 2 Migrar · 3 Retirar |
| Producto Peitho | One-pager, estado de arquitectura, 2 prototipos de diseño, comparación con la herramienta anterior, postulación a fondo público | 1 Mantener · 1 Mejorar · 1 Migrar · 3 Retirar |
| Canal partnership (gremio TI y partners tecnológicos) | MVP navegable, calculadora para el socio y calculadora interna, modelo comercial, 2 presentaciones, notas de reunión | 1 Mantener · 1 Mejorar · 4 Migrar · 1 Retirar |
| Servicio de prospección / reportería a clientes | Reporte de prospección de un cliente; prototipos Radar ABM y Centro de mando SDR (ya reemplazados por la plataforma propia) | 1 Migrar · 2 Retirar |
| Marketing y comunicaciones | Reporte y mapa de contenido de LinkedIn, Newsletter interna (BD, Claude, Gmail), cláusula de servicio para contratos | 2 Mantener · 1 Mejorar · 1 Migrar |
| Marca relacionada W | Tablero de marketing (GA4, Meta, HubSpot) y tablero SEO, que un proceso externo regenera | 1 Mantener · 1 Migrar |
| Gobierno interno | 4 notas de reunión de líderes y temas internos; plantilla de una sesión de líderes y una lámina de un solo uso | 4 Migrar · 2 Retirar |

**Totales:** 7 Mantener en Claude · 4 Mejorar en Claude · 18 Migrar a infraestructura propia (en su mayoría documentos que deben ir al repositorio documental corporativo) · 11 Retirar. **Acceso:** 27 solo el dueño, 9 personas puntuales, 4 toda la organización, 0 públicos.

## Los 5 riesgos principales

1. **Información confidencial en documentos personales:** sueldos de personas con nombre (propuesta salarial y 2 simuladores), finanzas del directorio con la facturación de unos 23 clientes, ventas y participación societaria (postulación al fondo). Están en la cuenta de una sola persona, sin repositorio corporativo ni clasificación de la información.
2. **Datos personales de terceros dentro del código:**
   - Los datos de 10 leads (nombre, correo y mensaje) de la marca W, visibles para toda la organización.
   - Nombre y cargo de 11 contactos de prospectos en un reporte a cliente.
   - Contrapartes reales en los prototipos de Peitho.
   - Gustos, fechas y fotos de empleados en la Newsletter.

   Esto es relevante para la Ley 21.719, y para la normativa de EE.UU. y Canadá en el caso de la marca W.
3. **Continuidad concentrada en una persona:**
   - 35 de los 40 artefactos viven en el usuario del CEO, sin dueño de respaldo.
   - Los tableros de la marca W se regeneran con credenciales de alguien no identificado.
   - La Newsletter envía correos desde el Gmail de quien la opera.
4. **Control de acceso y auditoría débiles en las apps con base de datos:** OKR 2027 y Newsletter tienen colecciones sin regla explícita (quedan con los permisos por defecto), no tienen bitácora de quién cambia qué ni respaldo exportable programado.
5. **Duplicados y versiones superadas:** hay 11 artefactos para retirar, entre ellos prototipos con nombres reales de 11 a 20 clientes compartidos con la organización. Hay dos calculadoras casi iguales, una «interna, no compartir» y otra para el socio, que se pueden confundir al compartir. Un documento técnico de Peitho está desactualizado.

**Recursos:** no se encontraron llamadas a Claude repetidas ni procesos que debieran ser por lotes. Solo la Newsletter llama a Claude (saludos de cumpleaños, bajo volumen). El costo de IA relevante está en la plataforma propia, no en los artefactos.

## Dudas abiertas (sin verificar)

- Plan de claude.ai (Team o Enterprise), política de retención, SSO y registros de auditoría a nivel de organización.
- Dueño de los 5 artefactos compartidos y quién ejecuta la regeneración de los tableros de la marca W.
- Artefactos de otros miembros de la organización que no estén compartidos con el CEO (este levantamiento cubre solo los que él puede abrir).
- Si hay clientes o titulares de datos en Europa (no se vio evidencia, así que no se evaluó GDPR).
- Autorización de uso de los ~30 logos de clientes en la presentación con partners.
- Comentarios de los documentos y 7 a 11 láminas por presentación que no se revisaron.
- Si la propuesta de Snow debe cubrir también la plataforma propia (Vercel / Supabase / Railway), que es donde está la mayor parte de los datos y del riesgo.
