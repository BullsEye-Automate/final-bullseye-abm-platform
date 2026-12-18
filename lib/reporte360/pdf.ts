// PDF del Reporte SDR 360 (18-dic-2026, pedido de Adolfo: la imagen larga se
// veía borrosa al reenviarla por WhatsApp, que comprime las fotos). Tres
// páginas (resumen y alertas · clientes y stock · SDR por célula), cada una
// dibujada con el mismo diseño de image.tsx y puesta en el PDF con pdf-lib.
// Por WhatsApp va como documento, sin compresión, y se puede agrandar.
import { PDFDocument } from "pdf-lib";
import type { Report360Data } from "./data";
import { PARTS, renderReport360Png } from "./image";
import { dayLabel } from "./format";

const PAGE_W = 540; // puntos: el PNG de 1080 px queda a 2x (nítido al hacer zoom)

export async function renderReport360Pdf(r: Report360Data): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Reporte SDR 360 · ${dayLabel(r.day)}`);
  pdf.setAuthor("BullsEye");
  pdf.setCreator("portal.bullseye-abm.com");
  for (const part of PARTS) {
    const png = await renderReport360Png(r, part);
    const img = await pdf.embedPng(png);
    const h = (img.height * PAGE_W) / img.width;
    const page = pdf.addPage([PAGE_W, h]);
    page.drawImage(img, { x: 0, y: 0, width: PAGE_W, height: h });
  }
  return Buffer.from(await pdf.save());
}
