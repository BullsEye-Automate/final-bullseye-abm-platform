import { describe, expect, it } from "vitest";
import { AI_PROCESSES, classifyFunction, consoleKeys, type AiProcess } from "@/lib/aiProcesses";

describe("registro de procesos de IA", () => {
  const procs = Object.keys(AI_PROCESSES) as AiProcess[];

  it("cada proceso tiene área, dueño, llave y variable con el formato acordado", () => {
    for (const p of procs) {
      const d = AI_PROCESSES[p];
      expect(d.envVar).toMatch(/^ANTHROPIC_KEY_[A-Z_]+$/);
      expect(d.keyName).toMatch(/^(cont|pros|sdr|rep|plat|com)-[a-z0-9-]+$/);
      expect(d.keyName.endsWith(`-${d.dueno}`)).toBe(true);
      expect(d.functionName).toMatch(/^[a-z0-9_]+$/);
    }
  });

  it("una variable = una llave (y viceversa)", () => {
    const byEnv = new Map<string, string>();
    const byKey = new Map<string, string>();
    for (const p of procs) {
      const d = AI_PROCESSES[p];
      expect(byEnv.get(d.envVar) ?? d.keyName).toBe(d.keyName);
      expect(byKey.get(d.keyName) ?? d.envVar).toBe(d.envVar);
      byEnv.set(d.envVar, d.keyName);
      byKey.set(d.keyName, d.envVar);
    }
    expect(consoleKeys().length).toBe(byEnv.size);
  });

  it("function_name único (las series históricas no se mezclan)", () => {
    const names = procs.map((p) => AI_PROCESSES[p].functionName);
    expect(new Set(names).size).toBe(names.length);
  });

  it("decisiones de BullsEye: P01 de jguajardo, P02 en Prospección (amadriz), P18 en Plataforma", () => {
    expect(AI_PROCESSES.cont_secuencias.dueno).toBe("jguajardo");
    expect(AI_PROCESSES.cont_secuencias_revision.grupo).toBe("P01");
    expect(AI_PROCESSES.pros_senales_llamadas).toMatchObject({ area: "Prospección", dueno: "amadriz", grupo: "P02" });
    expect(AI_PROCESSES.plat_config_clay.area).toBe("Plataforma");
    expect(AI_PROCESSES.plat_config_clay.keyName.startsWith("plat-")).toBe(true);
  });

  it("clasifica filas antiguas por function_name", () => {
    expect(classifyFunction("message_review_haiku")).toMatchObject({ proceso: "cont_secuencias_revision", area: "Contenido", grupo: "P01" });
    expect(classifyFunction("sales_nav_recommendations").grupo).toBe("P23");
    expect(classifyFunction("algo_nuevo").area).toBe("Sin clasificar");
  });
});
