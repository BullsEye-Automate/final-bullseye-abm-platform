import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// HubSpot retira las APIs con versión numérica (v1–v4) en septiembre de 2027.
// Toda llamada debe usar la versión con fecha (/crm/objects/2026-09/…, etc.).
// Única excepción: el respaldo de /calling/v1/dispositions en lib/hubspot.ts
// (no tiene equivalente con fecha; solo se usa si la propiedad falla).
const LEGACY = /\/(crm\/v\d|account-info\/v\d|contacts\/v\d|engagements\/v\d|owners\/v\d|properties\/v\d|companies\/v\d|deals\/v\d|calling\/v\d|oauth\/v1|automation\/v\d)\//;
const ALLOWED = [{ file: join("lib", "hubspot.ts"), text: "/calling/v1/dispositions" }];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx|js|mjs)$/.test(f) ? [p] : [];
  });
}

describe("versiones de la API de HubSpot", () => {
  it("no quedan rutas v1–v4 de HubSpot en el código", () => {
    const bad: string[] = [];
    for (const f of ["lib", "app", "components"].flatMap(files)) {
      readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return; // comentarios
        if (!LEGACY.test(line)) return;
        if (ALLOWED.some((a) => f === a.file && line.includes(a.text))) return;
        bad.push(`${f}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
