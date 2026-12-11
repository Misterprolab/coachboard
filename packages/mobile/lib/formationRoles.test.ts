import { describe, expect, test } from "bun:test";
import { deriveRoles, effectiveRoles, type RoleSlot } from "./formationRoles";

// Coordinate come le produce getFormationPositions: GK y=88, linee y 66/44/22.
function slot(playerId: string, x: number, y: number, extra: Partial<RoleSlot> = {}): RoleSlot {
  return { playerId, x, y, ...extra };
}

function formation433(): RoleSlot[] {
  return [
    slot("gk", 50, 88),
    slot("d1", 10, 66), slot("d2", 37, 66), slot("d3", 63, 66), slot("d4", 90, 66),
    slot("m1", 14, 44), slot("m2", 50, 44), slot("m3", 86, 44),
    slot("a1", 14, 22), slot("a2", 50, 22), slot("a3", 86, 22),
  ];
}

describe("deriveRoles", () => {
  test("4-3-3: terzini TS/TD, centrali DC, ali AS/AD", () => {
    const r = deriveRoles(formation433());
    expect(r.get("gk")).toBe("POR");
    expect([r.get("d1"), r.get("d2"), r.get("d3"), r.get("d4")]).toEqual(["TS", "DC", "DC", "TD"]);
    expect([r.get("m1"), r.get("m2"), r.get("m3")]).toEqual(["CC", "CDC", "CC"]);
    expect([r.get("a1"), r.get("a2"), r.get("a3")]).toEqual(["AS", "PC", "AD"]);
  });

  test("3-5-2: braccetti DCS/DCD, quinti ES/ED, due PC", () => {
    const r = deriveRoles([
      slot("gk", 50, 88),
      slot("d1", 14, 66), slot("d2", 50, 66), slot("d3", 86, 66),
      slot("m1", 8, 44), slot("m2", 31, 44), slot("m3", 50, 44), slot("m4", 69, 44), slot("m5", 92, 44),
      slot("a1", 20, 22), slot("a2", 80, 22),
    ]);
    expect([r.get("d1"), r.get("d2"), r.get("d3")]).toEqual(["DCS", "DC", "DCD"]);
    expect([r.get("m1"), r.get("m2"), r.get("m3"), r.get("m4"), r.get("m5")]).toEqual(["ES", "CC", "CDC", "CC", "ED"]);
    expect([r.get("a1"), r.get("a2")]).toEqual(["PC", "PC"]);
  });

  test("4-4-2: esterni di centrocampo ES/ED", () => {
    const r = deriveRoles([
      slot("gk", 50, 88),
      slot("d1", 10, 66), slot("d2", 37, 66), slot("d3", 63, 66), slot("d4", 90, 66),
      slot("m1", 10, 44), slot("m2", 37, 44), slot("m3", 63, 44), slot("m4", 90, 44),
      slot("a1", 20, 22), slot("a2", 80, 22),
    ]);
    expect([r.get("m1"), r.get("m2"), r.get("m3"), r.get("m4")]).toEqual(["ES", "CC", "CC", "ED"]);
    expect([r.get("a1"), r.get("a2")]).toEqual(["PC", "PC"]);
  });

  test("4-2-3-1: doppio mediano CDC, trequarti ES/TRQ/ED, PC", () => {
    const r = deriveRoles([
      slot("gk", 50, 88),
      slot("d1", 10, 68), slot("d2", 37, 68), slot("d3", 63, 68), slot("d4", 90, 68),
      slot("m1", 20, 52), slot("m2", 80, 52),
      slot("t1", 14, 36), slot("t2", 50, 36), slot("t3", 86, 36),
      slot("a1", 50, 18),
    ]);
    expect([r.get("m1"), r.get("m2")]).toEqual(["CDC", "CDC"]);
    expect([r.get("t1"), r.get("t2"), r.get("t3")]).toEqual(["ES", "TRQ", "ED"]);
    expect(r.get("a1")).toBe("PC");
  });

  test("5-3-2: difesa a 5 con TS/TD e braccetti", () => {
    const r = deriveRoles([
      slot("gk", 50, 88),
      slot("d1", 8, 66), slot("d2", 31, 66), slot("d3", 50, 66), slot("d4", 69, 66), slot("d5", 92, 66),
      slot("m1", 14, 44), slot("m2", 50, 44), slot("m3", 86, 44),
      slot("a1", 20, 22), slot("a2", 80, 22),
    ]);
    expect([r.get("d1"), r.get("d2"), r.get("d3"), r.get("d4"), r.get("d5")]).toEqual(["TS", "DCS", "DC", "DCD", "TD"]);
  });

  test("drag: un DC trascinato largo diventa terzino, e viceversa", () => {
    const slots = formation433();
    // d2 (centrale sinistro) trascinato sulla fascia sinistra, d1 si stringe al centro
    const moved = slots.map(s =>
      s.playerId === "d2" ? { ...s, x: 6 } : s.playerId === "d1" ? { ...s, x: 38 } : s);
    const r = deriveRoles(moved);
    expect(r.get("d2")).toBe("TS");
    expect(r.get("d1")).toBe("DC");
  });

  test("drag tra linee: un centrocampista avanzato in attacco diventa ala", () => {
    const slots = formation433().map(s => s.playerId === "m3" ? { ...s, x: 88, y: 20 } : s);
    const r = deriveRoles(slots);
    // Ora l'attacco ha 4 giocatori: AS, PC, PC, AD (m3 più largo a destra)
    expect(r.get("m3")).toBe("AD");
    expect(r.get("a3")).toBe("PC");
  });

  test("posizioni trascinate con y leggermente diverse restano una linea", () => {
    const slots = formation433().map(s => s.playerId === "d4" ? { ...s, y: 61 } : s);
    const r = deriveRoles(slots);
    expect(r.get("d4")).toBe("TD");
  });

  test("portiere riconosciuto anche con y sotto soglia se ruolo salvato POR", () => {
    const r = deriveRoles([
      slot("gk", 50, 76, { storedRole: "POR" }),
      slot("d1", 14, 60), slot("d2", 50, 60), slot("d3", 86, 60),
      slot("a1", 50, 20),
    ]);
    expect(r.get("gk")).toBe("POR");
    expect([r.get("d1"), r.get("d2"), r.get("d3")]).toEqual(["DCS", "DC", "DCD"]);
  });
});

describe("effectiveRoles", () => {
  test("override manuale vince sulla derivazione", () => {
    const slots = formation433().map(s =>
      s.playerId === "d1" ? { ...s, manualRole: "LIB" } : s);
    const r = effectiveRoles(slots);
    expect(r.get("d1")).toBe("LIB");
    expect(r.get("d4")).toBe("TD");
  });

  test("senza override vale il ruolo derivato, non quello salvato vecchio", () => {
    // Vecchie formazioni salvate con DC/PC generici: la derivazione li corregge.
    const slots = formation433().map(s => ({ ...s, storedRole: s.playerId.startsWith("d") ? "DC" : s.playerId.startsWith("a") ? "PC" : "CC" }));
    const r = effectiveRoles(slots);
    expect(r.get("d1")).toBe("TS");
    expect(r.get("a1")).toBe("AS");
    expect(r.get("a3")).toBe("AD");
  });
});
