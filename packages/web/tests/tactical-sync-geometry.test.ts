import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  fitField, rescalePoints, rescaleLines, dragCoord, FIELD_RATIOS,
} from "../../mobile/lib/tacticalGeometry";
import {
  applyPendingOps, coalesceQueue, pruneStaleOps, sanitizeQueue,
  isRetryableSyncError, normalizeScheme,
  type QueueOp, type TacticalScheme,
} from "../../mobile/lib/tacticalSyncLogic";

// QA 15 dic 2026 — rischi P1: sync schemi offline (resurrezioni/perdite) e
// geometria Campo Tattico al resize. Logica pura in lib mobile, qui testata;
// le schermate sono coperte da regressioni statiche in fondo.

const UUID = "123e4567-e89b-12d3-a456-426614174000";
const scheme = (over: Partial<TacticalScheme> = {}): TacticalScheme => ({
  id: UUID, clientId: "board_1", name: "Schema", formation: "4-3-3",
  fieldType: "full", players: [{ id: 1, x: 100, y: 200, label: "PC", color: "#fff", team: "home" }],
  lines: [], fieldTexts: [], fieldW: 343, fieldH: 343 * 1.55, savedAt: 1000, ...over,
});
const upsert = (s: TacticalScheme, at = s.savedAt): QueueOp =>
  ({ kind: "upsert", opId: `op_${at}_${s.id}`, at, scheme: s });
const del = (id: string, at: number, clientId?: string): QueueOp =>
  ({ kind: "delete", opId: `op_del_${at}`, at, id, clientId: clientId ?? null });
const patch = (id: string, p: object, at: number, fallback = scheme()): QueueOp =>
  ({ kind: "patch", opId: `op_patch_${at}`, at, id, clientId: null, patch: p, fallback });

describe("geometria: fitField preserva il rapporto d'aspetto", () => {
  test("telefono 375px: larghezza 343, altezza proporzionale", () => {
    const d = fitField(375, 800, "full");
    expect(d.w).toBe(343);
    expect(d.h).toBeCloseTo(343 * FIELD_RATIOS.full, 1);
  });
  test("desktop largo: cap 560px", () => {
    expect(fitField(1920, 1080, "full").w).toBe(560);
    expect(fitField(1920, 1080, "half").w).toBe(560);
  });
  test("altezza poca (rotazione landscape): si restringe la larghezza, niente schiacciamento", () => {
    const d = fitField(800, 360, "full");
    expect(d.h).toBeLessThanOrEqual(360);
    expect(d.h / d.w).toBeCloseTo(FIELD_RATIOS.full, 2);
  });
  test("mezzo campo e 3/4: ratio rispettato a ogni area", () => {
    for (const ft of ["full", "half", "threequarter"] as const) {
      for (const [aw, ah] of [[320, 600], [375, 500], [768, 1024], [1440, 700]] as const) {
        const d = fitField(aw, ah, ft);
        expect(d.h / d.w).toBeCloseTo(FIELD_RATIOS[ft], 2);
        expect(d.w).toBeLessThanOrEqual(560);
        expect(d.h).toBeLessThanOrEqual(ah + 0.01);
      }
    }
  });
});

describe("geometria: riscalamento proporzionale al resize", () => {
  test("pedine/testi/frecce mantengono la posizione relativa 343 → 560 → 288", () => {
    const from = fitField(375, 900, "full");
    const desktop = fitField(1600, 1200, "full");
    const small = fitField(320, 700, "full");
    const players = [{ id: 1, x: from.w * 0.82, y: from.h * 0.26 }];
    const lines = [{ id: 2, x1: from.w * 0.1, y1: from.h * 0.9, x2: from.w * 0.5, y2: from.h * 0.2 }];
    const [pDesk] = rescalePoints(players, from, desktop);
    expect(pDesk.x / desktop.w).toBeCloseTo(0.82, 6);
    expect(pDesk.y / desktop.h).toBeCloseTo(0.26, 6);
    const [pSmall] = rescalePoints([pDesk], desktop, small);
    expect(pSmall.x / small.w).toBeCloseTo(0.82, 6);
    expect(pSmall.y / small.h).toBeCloseTo(0.26, 6);
    const [lDesk] = rescaleLines(lines, from, desktop);
    expect(lDesk.x2 / desktop.w).toBeCloseTo(0.5, 6);
    expect(lDesk.y1 / desktop.h).toBeCloseTo(0.9, 6);
  });
  test("drag dopo resize: partenza normalizzata, nessun salto", () => {
    // Pedina a metà campo su 343px, campo ridimensionato a 560: con delta 0
    // resta a metà (280), non alla vecchia coordinata pixel (171).
    expect(dragCoord(0.5, 0, 560, 14)).toBe(280);
    expect(dragCoord(0.5, 30, 560, 14)).toBe(310);
    // Clamp ai bordi anche su campo piccolo.
    expect(dragCoord(0.99, 500, 288, 14)).toBe(274);
    expect(dragCoord(0.01, -500, 288, 14)).toBe(14);
  });
});

describe("sync offline: coalescing coda", () => {
  test("delete dopo upsert offline: resta solo il delete (niente resurrezione)", () => {
    const q = coalesceQueue([upsert(scheme({ id: "board_9", clientId: "board_9" }))], del("board_9", 2000));
    expect(q.map(o => o.kind)).toEqual(["delete"]);
  });
  test("upsert dopo delete: ordine conservato (cancella e ricrea)", () => {
    const q = coalesceQueue([del(UUID, 1000)], upsert(scheme({ savedAt: 2000 })));
    expect(q.map(o => o.kind)).toEqual(["delete", "upsert"]);
  });
  test("due upsert: resta solo il più recente (il vecchio non sovrascrive)", () => {
    const q = coalesceQueue(
      [upsert(scheme({ name: "Vecchio", savedAt: 1000 }))],
      upsert(scheme({ name: "Nuovo", savedAt: 2000 }))
    );
    expect(q).toHaveLength(1);
    expect((q[0] as any).scheme.name).toBe("Nuovo");
  });
  test("rinomina/preferito si fondono nell'upsert in coda", () => {
    const q = coalesceQueue(
      [upsert(scheme({ name: "A", favorite: false }))],
      patch(UUID, { name: "B", favorite: true }, 2000)
    );
    expect(q).toHaveLength(1);
    expect((q[0] as any).scheme.name).toBe("B");
    expect((q[0] as any).scheme.favorite).toBe(true);
  });
  test("patch su schema con delete in coda: scartata", () => {
    const q = coalesceQueue([del(UUID, 1000)], patch(UUID, { name: "B" }, 2000));
    expect(q.map(o => o.kind)).toEqual(["delete"]);
  });
  test("coda legacy senza opId/at viene normalizzata, delete non scartata", () => {
    const q = sanitizeQueue([
      { kind: "delete", id: UUID },
      { kind: "upsert", scheme: scheme({ id: "board_2", clientId: "board_2" }) },
      { kind: "bogus" },
      null,
    ], 5000);
    expect(q).toHaveLength(2);
    expect(q[0].at).toBe(5000);
  });
});

describe("sync offline: merge server + pending", () => {
  test("delete in coda nasconde lo schema anche se il server lo restituisce", () => {
    const list = applyPendingOps([scheme()], [del(UUID, 2000)]);
    expect(list).toHaveLength(0);
  });
  test("upsert in coda si vede anche se il server non lo conosce", () => {
    const local = scheme({ id: "board_7", clientId: "board_7", savedAt: 2000 });
    const list = applyPendingOps([], [upsert(local)]);
    expect(list).toHaveLength(1);
    expect(list[0].pendingSync).toBe(true);
  });
  test("patch in coda aggiorna solo nome/preferito, contenuto server intatto", () => {
    const server = scheme({ name: "Vecchio nome", savedAt: 3000 });
    const list = applyPendingOps([server], [patch(UUID, { name: "Nuovo nome" }, 2000)]);
    expect(list[0].name).toBe("Nuovo nome");
    expect(list[0].players).toEqual(server.players);
    expect(list[0].pendingSync).toBe(true);
  });
  test("copia offline più vecchia non copre la versione server più recente", () => {
    const server = scheme({ name: "Server", savedAt: 3000 });
    const stale = scheme({ name: "Offline vecchio", savedAt: 1000 });
    const list = applyPendingOps([server], [upsert(stale)]);
    expect(list[0].name).toBe("Server");
  });
});

describe("sync offline: conflitti savedAt", () => {
  test("upsert offline superato da modifica server più recente: scartato", () => {
    const { queue, dropped } = pruneStaleOps(
      [upsert(scheme({ savedAt: 1000 }))],
      [scheme({ savedAt: 2000 })]
    );
    expect(queue).toHaveLength(0);
    expect(dropped).toHaveLength(1);
  });
  test("upsert offline più recente del server: tenuto", () => {
    const { queue } = pruneStaleOps([upsert(scheme({ savedAt: 3000 }))], [scheme({ savedAt: 2000 })]);
    expect(queue).toHaveLength(1);
  });
  test("delete offline ma schema modificato sul server dopo: delete annullato", () => {
    const { queue, dropped } = pruneStaleOps([del(UUID, 1000)], [scheme({ savedAt: 2000 })]);
    expect(queue).toHaveLength(0);
    expect(dropped).toHaveLength(1);
  });
  test("patch non viene mai scartata per timestamp", () => {
    const { queue } = pruneStaleOps([patch(UUID, { favorite: true }, 1000)], [scheme({ savedAt: 9000 })]);
    expect(queue).toHaveLength(1);
  });
});

describe("sync offline: errori e normalizzazione", () => {
  test("rete/5xx/401/403 ritentabili, validazione no", () => {
    expect(isRetryableSyncError(new Error("offline"))).toBe(true);
    expect(isRetryableSyncError({ status: 0 })).toBe(true);
    expect(isRetryableSyncError({ status: 503 })).toBe(true);
    expect(isRetryableSyncError({ status: 401 })).toBe(true);
    expect(isRetryableSyncError({ status: 400 })).toBe(false);
    expect(isRetryableSyncError({ status: 422 })).toBe(false);
  });
  test("normalizeScheme: fieldH di default coerente col tipo campo", () => {
    const half = normalizeScheme({ id: "b1", name: "x", fieldType: "half", fieldW: 400 });
    expect(half.fieldH).toBeCloseTo(400 * 0.85, 5);
    const full = normalizeScheme({ id: UUID, name: "x", fieldType: "full", fieldW: 560, fieldH: 868, pendingSync: true });
    expect(full.fieldH).toBe(868);
    expect(full.pendingSync).toBe(true);
    expect(full.clientId).toBeNull(); // mai UUID come clientId
  });
});

describe("regressioni statiche schermate", () => {
  const tactical = readFileSync(join(import.meta.dir, "../../mobile/app/tactical.tsx"), "utf8");
  const library = readFileSync(join(import.meta.dir, "../../mobile/app/tactical-library.tsx"), "utf8");
  const sync = readFileSync(join(import.meta.dir, "../../mobile/lib/tacticalSync.ts"), "utf8");

  test("campo: misura da layout reale, niente larghezza fissa al mount", () => {
    expect(tactical).toContain("setFieldAreaWidth(e.nativeEvent.layout.width)");
    expect(tactical).toContain("fitField(fieldAreaWidth, fieldAreaHeight, fieldType)");
    expect(tactical).toContain("rescalePoints(cur, prev, dims)");
    expect(tactical).not.toContain("const FW =");
  });
  test("campo e libreria: retry sync al ritorno rete/focus", () => {
    expect(tactical).toContain('window.addEventListener("online", retry)');
    expect(tactical).toContain("useFocusEffect(useCallback(() => { flushSyncQueue()");
    expect(library).toContain('window.addEventListener("online", onOnline)');
    expect(library).toContain("visibilitychange");
  });
  test("libreria: rinomina/preferito via patch parziale, niente scritture cache dirette", () => {
    expect(library).toContain("updateSchemeMeta(boardToScheme(board), { name })");
    expect(library).toContain("updateSchemeMeta(boardToScheme(board), { favorite: !board.favorite })");
    expect(library).not.toContain("AsyncStorage");
  });
  test("sync: cache persiste dimensioni/clientId/pending, merge con coda, owner-scoped", () => {
    expect(sync).toContain("applyPendingOps(base, flushed.remaining, cache)");
    expect(sync).toContain("pruneStaleOps");
    expect(sync).toContain("assertOwner(owner)");
    expect(sync).not.toContain("slice(-50)");
  });
});
