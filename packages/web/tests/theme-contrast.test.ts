/**
 * Contrasto dei temi CoachBoard (WCAG): legge le palette reali da
 * packages/mobile/lib/themeStore.ts e verifica che testo, testo secondario
 * e testo attenuato restino leggibili su sfondo e schede in tutti i preset.
 * Soglie: testo principale ≥ 7, secondario ≥ 4.5, attenuato ≥ 3.5.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "fs";
import { join } from "path";

const src = readFileSync(join(import.meta.dir, "../../mobile/lib/themeStore.ts"), "utf8");

function preset(name: string): Record<string, string> {
  const m = src.match(new RegExp(`export const ${name}[^=]*= \\{([\\s\\S]*?)\\};`));
  if (!m) throw new Error(`Preset ${name} non trovato`);
  const out: Record<string, string> = {};
  for (const mm of m[1].matchAll(/(\w+):\s*'(#[0-9a-fA-F]{6})'/g)) out[mm[1]] = mm[2];
  return out;
}

function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const f = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(a: string, b: string): number {
  const l1 = luminance(a), l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe("contrasto temi (WCAG)", () => {
  for (const name of ["PRESET_LIGHT", "PRESET_GREEN", "PRESET_DARK"]) {
    test(`${name}: testo leggibile su sfondo e schede`, () => {
      const p = preset(name);
      for (const surface of [p.bg, p.bgCard]) {
        expect(ratio(p.text, surface)).toBeGreaterThanOrEqual(7);
        expect(ratio(p.textMuted, surface)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(p.textDim, surface)).toBeGreaterThanOrEqual(3.5);
      }
    });
  }

  test("default tema = Chiaro (light) per chi non ha mai scelto", () => {
    expect(src).toContain("DEFAULT_THEME_ID: ThemeId = 'light'");
  });
});

describe("persistenza tema anti-race (QA 14 dic)", () => {
  test("chooseTheme: locale più recente vince sul server in ritardo", () => {
    expect(src).toContain("server.updatedAt > local.updatedAt ? server : local");
  });
  test("tema locale applicato al primo render, niente flash", () => {
    expect(src).toContain("initialLocalTheme");
    expect(src).toContain("readLocalThemeSync()");
  });
  test("AuthGate non blocca il render in attesa della rete", () => {
    const layout = readFileSync(join(import.meta.dir, "../../mobile/app/_layout.tsx"), "utf8");
    expect(layout).toContain("NON bloccare il render");
    expect(layout).not.toContain("if (!checked) return null");
  });
});
