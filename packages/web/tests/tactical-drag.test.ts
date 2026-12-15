import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Regressione "Muovi" Campo Tattico (15 dic 2026): su React Native Web,
// Pressable compone i propri handler responder DOPO le props ricevute e
// sovrascrive onResponderGrant/Move/Release del PanResponder. Risultato:
// le pedine non si trascinavano né con touch né con mouse. Le pedine e i
// testi liberi devono restare View con panHandlers (come la Formazione).
const tactical = readFileSync(
  join(import.meta.dir, "../../mobile/app/tactical.tsx"),
  "utf8"
);

describe("Campo Tattico: drag Muovi", () => {
  test("nessun Pressable con panHandlers nel Campo Tattico", () => {
    expect(tactical).not.toContain("<Pressable");
  });

  test("pedine e testi liberi sono View trascinabili con long-press manuale", () => {
    expect(tactical).toContain("{...pr.panHandlers}");
    expect(tactical).toContain("onMoveShouldSetPanResponderCapture");
    expect(tactical).toContain("setEditingPlayer({ id: current.id, label: current.label })");
    expect(tactical).toContain("setEditingText({ id: current.id, text: current.text })");
    expect(tactical).toContain('touchAction: "none"');
  });
});
