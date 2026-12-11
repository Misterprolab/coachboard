/**
 * Regression test PDF (bun test) — nato dal guasto dell'11 dicembre 2026:
 * il chunk html2pdf referenziato dal bundle non era stato pushato nel repo,
 * il server rispondeva con index.html e OGNI export PDF cadeva nel vecchio
 * flusso di stampa. Questi test rendono impossibile ripetere l'errore:
 *
 * 1. Completezza dist: ogni chunk JS referenziato dall'entry del bundle
 *    committato (packages/web/expo-dist) deve esistere come file nel dist.
 * 2. Template: ogni export PDF (Rosa, Foglio Partita, Convocazione, Seduta,
 *    Campo Tattico, Comandi Partita) genera HTML con le sezioni attese.
 *    I template vivono in packages/mobile/lib/pdfExport.ts: li esercitiamo
 *    con Platform nativa simulata, catturando l'HTML passato a expo-print.
 */
import { describe, test, expect, mock } from "bun:test";
import { readFileSync, existsSync, readdirSync } from "fs";
import { join } from "path";

const DIST = join(import.meta.dir, "..", "expo-dist");
const JS_DIR = join(DIST, "_expo", "static", "js", "web");

// ─── 1. Completezza del bundle committato ────────────────────────────────────
describe("bundle expo-dist completo", () => {
  test("index.html referenzia entry esistenti", () => {
    const index = readFileSync(join(DIST, "index.html"), "utf8");
    const scripts = [...index.matchAll(/_expo\/static\/js\/web\/([A-Za-z0-9._-]+\.js)/g)].map((m) => m[1]);
    expect(scripts.length).toBeGreaterThan(0);
    for (const s of scripts) expect(existsSync(join(JS_DIR, s))).toBe(true);
  });

  test("ogni chunk referenziato dall'entry esiste nel dist (incluso html2pdf)", () => {
    const files = readdirSync(JS_DIR);
    const entry = files.find((f) => f.startsWith("entry-") && f.endsWith(".js"));
    expect(entry).toBeTruthy();
    const entrySrc = readFileSync(join(JS_DIR, entry!), "utf8");
    const refs = new Set<string>();
    for (const m of entrySrc.matchAll(/static\/js\/web\/([A-Za-z0-9._-]+\.js)/g)) refs.add(m[1]);
    for (const m of entrySrc.matchAll(/"([A-Za-z0-9_-]+-[a-f0-9]{16,}\.js)"/g)) refs.add(m[1]);
    expect(refs.size).toBeGreaterThan(0);
    const missing = [...refs].filter((r) => !existsSync(join(JS_DIR, r)));
    expect(missing).toEqual([]);
    // Il chunk della generazione PDF deve esserci sempre:
    expect(files.some((f) => f.startsWith("html2pdf-"))).toBe(true);
  });
});

// ─── 2. Template di ogni export ──────────────────────────────────────────────
let capturedHtml = "";
mock.module("react-native", () => ({ Platform: { OS: "ios" } }));
mock.module("expo-print", () => ({
  printToFileAsync: async ({ html }: { html: string }) => {
    capturedHtml = html;
    return { uri: "file:///tmp/test.pdf" };
  },
}));
mock.module("expo-sharing", () => ({
  isAvailableAsync: async () => false,
  shareAsync: async () => {},
}));

const pdf = await import("../../mobile/lib/pdfExport");
const header = { teamName: "USD San Marco Avenza U19", title: "Test", subtitle: "vs Romagnano" };

async function capture(fn: () => void): Promise<string> {
  capturedHtml = "";
  fn();
  await new Promise((r) => setTimeout(r, 30));
  return capturedHtml;
}

describe("template export PDF", () => {
  test("Comandi Partita: tutte le sezioni e semantica /", async () => {
    const html = await capture(() =>
      pdf.exportComandiPdf(header, {
        opponent: "Romagnano",
        date: "12 dic 2026",
        time: "17.00",
        venue: "Deste",
        formation: "4-3-3",
        sections: [
          { title: "Calci d'angolo — Offensivi", rows: [
            { label: "Batte da SX", players: "Rocchi" },
            { label: "Treno", players: "Molini/Rocchi/Batca" },
          ]},
          { title: "Calci d'angolo — Difensivi", rows: [{ label: "Zona 1", players: "Oliva" }] },
          { title: "Punizioni laterali / 3-4", rows: [{ label: "Attacco area", players: "Bertola" }] },
          { title: "Punizione zona tiro", rows: [{ label: "Battitore", players: "Molini" }] },
          { title: "Rigoristi", rows: [{ label: "Rigorista 1", players: "Tasca" }] },
          { title: "Barriera", rows: [{ label: "Barriera 1", players: "Oliva" }] },
        ],
        matchNotes: "Attenzione alle ripartenze.",
      })
    );
    expect(html).toContain('id="fitpage"');
    for (const s of ["Offensivi", "Difensivi", "Punizioni laterali", "zona tiro", "Rigoristi", "Barriera", "Note partita"])
      expect(html).toContain(s);
    expect(html).toContain("Molini/Rocchi/Batca");
    expect(html).toContain("Romagnano");
    expect(html).toContain("Deste");
  });

  test("Comandi Partita: etichette e sezioni personalizzate del mister", async () => {
    const html = await capture(() =>
      pdf.exportComandiPdf(header, {
        opponent: "Romagnano",
        date: "12 dic 2026",
        sections: [
          { title: "Corner a favore", rows: [
            { label: "Sale sul primo palo", players: "Bertola" },
            { label: "Marca il loro 9", players: "Netti" },
          ]},
          { title: "Rimesse laterali", rows: [{ label: "Lunga in area", players: "Buscaino" }] },
        ],
        matchNotes: null,
      })
    );
    expect(html).toContain('id="fitpage"');
    expect(html).toContain("Corner a favore");
    expect(html).toContain("Sale sul primo palo");
    expect(html).toContain("Marca il loro 9");
    expect(html).toContain("Rimesse laterali");
    expect(html).toContain("Lunga in area");
  });

  test("Comandi Partita: Note partita sempre presenti, anche vuote (righe a mano)", async () => {
    const html = await capture(() =>
      pdf.exportComandiPdf(header, {
        opponent: "Romagnano",
        date: "12 dic 2026",
        sections: [
          { title: "Calci d'angolo — Offensivi", rows: [{ label: "Batte da DX", players: "Giusti" }] },
        ],
        matchNotes: null,
      })
    );
    expect(html).toContain("Note partita");
    expect(html).toContain("comandi-notes-body");
    // Righe guida per scrivere a mano:
    expect(html).toContain("repeating-linear-gradient");
  });

  test("Comandi Partita: due colonne (dispari sinistra, pari destra) e palette neutra", async () => {
    const html = await capture(() =>
      pdf.exportComandiPdf(header, {
        opponent: "Romagnano",
        date: "12 dic 2026",
        sections: [
          { title: "Calci d'angolo — Offensivi", rows: [{ label: "Treno", players: "Tasca/Zedda/Dumani" }] },
          { title: "Calci d'angolo — Difensivi", rows: [{ label: "Zona 1", players: "Molini" }] },
          { title: "Rigoristi", rows: [{ label: "Rigorista 1", players: "Tasca" }] },
          { title: "Barriera", rows: [{ label: "Barriera 1", players: "Molini" }] },
        ],
        matchNotes: "Occhio al loro 9 sul secondo palo.",
      })
    );
    const left = html.split("comandi-col-left")[1].split("comandi-col-right")[0];
    const right = html.split("comandi-col-right")[1].split("comandi-notes-section")[0];
    expect(left).toContain("1. Calci d'angolo — Offensivi");
    expect(left).toContain("3. Rigoristi");
    expect(right).toContain("2. Calci d'angolo — Difensivi");
    expect(right).toContain("4. Barriera");
    expect(html).toContain("5. Note partita");
    expect(html).toContain("Occhio al loro 9 sul secondo palo.");
    // Palette neutra: intestazioni grigie, niente verde MisterProLab nella scheda
    const comandiCss = html.split("scheda neutra")[1].split("</style>")[0];
    expect(comandiCss).toContain("#e8e8e8");
    expect(comandiCss).not.toContain("#0E5A3C");
    // Intestazione compatta con logo e griglia info partita
    expect(html).toContain("comandi-head-grid");
    expect(html).toContain("Squadra:");
    expect(html).toContain("Avversario:");
  });

  test("Rosa: fitpage e tabella giocatori", async () => {
    const html = await capture(() =>
      pdf.exportRosterPdf(header, {
        total: 2,
        groups: [{ role: "difensore", roleLabel: "Difensori", players: [
          { name: "Alberto Rocchi", number: 3, roleLabel: "TD" },
          { name: "Giusti", number: 7, roleLabel: "DC" },
        ]}],
      } as any)
    );
    expect(html).toContain('id="fitpage"');
    expect(html).toContain("Rocchi");
    expect(html).toContain("Difensori");
  });

  test("Foglio Partita: titolari, panchina, specialisti", async () => {
    const html = await capture(() =>
      pdf.exportMatchPdf(header, {
        opponent: "Romagnano", date: "2026-12-12", homeAway: "home", formation: "4-3-3",
        starters: [{ name: "Tasca", number: 9, role: "attaccante", positionRole: "PC" }],
        bench: [{ name: "Zedda", number: 18, role: "centrocampista" }],
        specialists: [{ label: "Rigori", value: "Tasca" }],
      } as any)
    );
    expect(html).toContain("Tasca");
    expect(html).toContain("Zedda");
    expect(html).toContain("Romagnano");
  });

  test("Convocazione: elenco convocati con numeri", async () => {
    const html = await capture(() =>
      pdf.exportConvocationPdf(header, {
        opponent: "Romagnano", date: "12 dic 2026",
        players: [{ name: "Rocchi", role: "difensore", number: 3 }],
      } as any)
    );
    expect(html).toContain("Rocchi");
    expect(html).toContain("Romagnano");
  });

  test("Seduta: esercitazioni e durata", async () => {
    const html = await capture(() =>
      pdf.exportSessionPdf(header, {
        title: "Seduta pre-partita", date: "11 dic 2026", duration: 75,
        exercises: [{ order: 1, name: "Rondò 5vs3", category: "possesso", categoryLabel: "Possesso", categoryColor: "#0E5A3C", duration: 15, description: "Possesso in quadrato." }],
      } as any)
    );
    expect(html).toContain("Rondò 5vs3");
    expect(html).toContain("Possesso in quadrato");
  });

  test("Campo Tattico: SVG incluso", async () => {
    const html = await capture(() =>
      pdf.exportTacticalPdf(header, { boardName: "Schema corner", svgContent: "<svg><rect/></svg>" })
    );
    expect(html).toContain("<svg>");
    expect(html).toContain("Schema corner");
  });
});
