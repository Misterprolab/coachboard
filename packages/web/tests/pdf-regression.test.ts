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
    // Palette neutra stampabile: intestazioni grigie; il verde brand resta
    // solo in accenti discreti (logo placeholder, piè di pagina), mai nelle sezioni
    const comandiCss = html.split("scheda da panchina")[1].split("</style>")[0];
    expect(comandiCss).toContain("#e8e8e8");
    const sectionTitleRule = comandiCss.split(".comandi-section-title")[1].split("}")[0];
    expect(sectionTitleRule).not.toContain("#0E5A3C");
    expect(comandiCss).toContain("#D4AF37"); // filetto oro sotto il titolo
    // Intestazione compatta con logo e griglia info partita
    expect(html).toContain("comandi-head-grid");
    expect(html).toContain("Squadra:");
    expect(html).toContain("Avversario:");
  });

  test("Comandi Partita: logo squadra grande e non schiacciato (proporzioni preservate)", async () => {
    const html = await capture(() =>
      pdf.exportComandiPdf({ ...header, logoUrl: "https://example.com/logo-largo.png" } as any, {
        opponent: "Avversario",
        date: "12 dic 2026",
        sections: [{ title: "Calci d'angolo — Offensivi", rows: [{ label: "Treno", players: "Bianchi" }] }],
        matchNotes: null,
      })
    );
    // Altezza ~14.8mm (56px @96dpi), larghezza automatica: niente box quadrato forzato
    expect(html).toContain("height:56px !important");
    expect(html).toContain("width:auto !important");
    expect(html).toContain("object-fit:contain !important");
    expect(html).not.toContain("width:44px !important");
    expect(html).toContain("comandi-logo-box");
  });

  test("Comandi Partita: layout riserva spazio alle note e sta in una pagina (vuote/brevi/lunghe)", () => {
    const base = {
      opponent: "Avversario",
      date: "12 dic 2026",
      sections: [
        { title: "Calci d'angolo — Offensivi", rows: [
          { label: "Batte da DX", players: "Bianchi" }, { label: "Batte da SX", players: "Verdi" },
          { label: "Treno", players: "Rossi/Neri/Gialli" }, { label: "Secondo palo", players: "Blu/Marrone" },
          { label: "Limite", players: "Grigi" }, { label: "Blocco", players: "Marrone/Blu" },
          { label: "Scambio", players: "Verdi/Bianchi" }, { label: "Si libera", players: "Rossi" },
          { label: "Dietro / Copertura", players: "Viola/Rosa" },
        ]},
        { title: "Calci d'angolo — Difensivi", rows: [
          { label: "Zona 1", players: "Grigi" }, { label: "Zona centro", players: "Blu" },
          { label: "Zona 2", players: "Viola" }, { label: "Cerca palla", players: "Marrone" },
          { label: "Marcatura uomo", players: "Rosa/Neri" }, { label: "Corto", players: "Bianchi" },
          { label: "Limite", players: "Verdi" }, { label: "Palo", players: "Gialli" },
          { label: "Alto", players: "Rossi" },
        ]},
        { title: "Punizioni laterali / 3-4", rows: [
          { label: "Batte da DX", players: "Bianchi/Grigi" }, { label: "Batte da SX", players: "Verdi/Grigi" },
          { label: "Attacco area", players: "Blu/Marrone" }, { label: "Limite", players: "Grigi/Verdi/Bianchi" },
          { label: "Dietro / Copertura", players: "Viola/Rosa" },
        ]},
        { title: "Punizione zona tiro", rows: [
          { label: "Battitore", players: "Bianchi/Verdi/Grigi" },
          { label: "Disturba barriera", players: "Neri" },
          { label: "Attacco laterale", players: "Viola/Rosa" },
        ]},
        { title: "Rigoristi", rows: [
          { label: "Rigorista 1", players: "Rossi" }, { label: "Rigorista 2", players: "Bianchi" },
          { label: "Rigorista 3", players: "Gialli" },
        ]},
        { title: "Barriera", rows: [
          { label: "Barriera 1", players: "Grigi" }, { label: "Barriera 2", players: "Verdi" },
          { label: "Barriera 3", players: "Neri" }, { label: "Barriera 4", players: "Viola" },
          { label: "Barriera 5", players: "Gialli" }, { label: "Rimane alto", players: "Rossi/Bianchi" },
        ]},
      ],
    };
    const longNotes = Array.from({ length: 10 }, (_, i) =>
      `Riga ${i + 1}: attenzione alle ripartenze sul lato debole e alla seconda palla al limite dell'area.`).join("\n");
    for (const matchNotes of [null, "Occhio al loro 9.", longNotes]) {
      const L = pdf.computeComandiLayout({ ...base, matchNotes } as any);
      // L'intera scheda (note incluse) sta nell'area utile A4 con margine di sicurezza
      expect(L.estHeightPx).toBeLessThanOrEqual(1000);
      // Le note hanno sempre spazio riservato: almeno 3 righe
      expect(L.notesLines).toBeGreaterThanOrEqual(3);
      expect(L.notesBodyPx).toBe(L.notesLines * L.notesLinePx + 6);
    }
    // Note lunghe: le righe riservate coprono tutto il testo (10 paragrafi)
    const Llong = pdf.computeComandiLayout({ ...base, matchNotes: longNotes } as any);
    expect(Llong.notesLines).toBeGreaterThanOrEqual(10);
    // Nessuna altezza fissa con !important che possa troncare il fondo pagina
    const html = pdf.buildComandiPdfHtml(header as any, { ...base, matchNotes: longNotes } as any);
    expect(html).not.toContain("height: 1028px !important");
    expect(html).toContain(`height:${Llong.notesBodyPx}px`);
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

  test("Foglio Partita: pagina piena, sezione Note/eventi sempre presente", async () => {
    const starters = Array.from({ length: 11 }, (_, i) => ({
      name: `Giocatore${i + 1} CognomeLungo${i + 1}`,
      number: i + 1,
      role: i === 0 ? "portiere" : i < 5 ? "difensore" : i < 8 ? "centrocampista" : "attaccante",
      posRole: ["POR", "TD", "DC", "DC", "TS", "CDC", "CC", "CC", "AD", "PC", "AS"][i],
      posX: 10 + (i % 4) * 25, posY: 15 + Math.floor(i / 4) * 25,
    }));
    const bench = Array.from({ length: 12 }, (_, i) => ({
      name: `Riserva${i + 1} Cognome${i + 1}`, number: 12 + i, role: "centrocampista",
    }));
    const data = {
      opponent: "Avversario", date: "2026-12-12", time: "17:00", venue: "Campo Comunale",
      homeAway: "home", competition: "Campionato", formation: "4-3-3",
      starters, bench,
      captain: "CognomeLungo6", cornerTakers: ["CognomeLungo9"], penaltyTakers: ["CognomeLungo10"],
    } as any;

    // Layout: riempie ~92–95% dell'altezza utile, mai oltre il budget
    const L = pdf.computeMatchLayout(data);
    expect(L.estHeightPx).toBeLessThanOrEqual(1006);
    expect(L.estHeightPx / 1047).toBeGreaterThanOrEqual(0.92);
    expect(L.notesLines).toBeGreaterThanOrEqual(4);
    expect(L.pitchH).toBeGreaterThanOrEqual(380); // campo ingrandito vs 360 originari

    // Senza eventi/note: sezione presente con righe da scrivere a mano
    const htmlEmpty = pdf.buildMatchPdfHtml(header as any, data);
    expect(htmlEmpty).toContain('id="fitpage"');
    expect(htmlEmpty).toContain("Note partita / eventi");
    expect(htmlEmpty).toContain("fp-notes-body");
    expect(htmlEmpty).toContain("repeating-linear-gradient");
    expect(htmlEmpty).toContain(`height:${L.notesBodyPx}px`);
    expect(htmlEmpty).toContain("height:56px !important"); // logo ~15mm, proporzioni preservate
    expect(htmlEmpty).toContain("object-fit:contain !important");

    // Con eventi e note: stampati nella sezione, minuti in evidenza
    const withEvents = {
      ...data,
      notes: "Occhio alle ripartenze sul lato debole.",
      events: ["Risultato: 2 – 1", "12' Gol CognomeLungo10 (assist CognomeLungo9)", "55' Cambio: entra Cognome1, esce CognomeLungo8", "70' Ammonizione CognomeLungo4"],
    };
    const Le = pdf.computeMatchLayout(withEvents as any);
    expect(Le.textLines).toBeGreaterThanOrEqual(5);
    expect(Le.notesLines).toBeGreaterThanOrEqual(Le.textLines);
    expect(Le.estHeightPx).toBeLessThanOrEqual(1006);
    const htmlEvents = pdf.buildMatchPdfHtml(header as any, withEvents as any);
    expect(htmlEvents).toContain("Risultato: 2 – 1");
    expect(htmlEvents).toContain("fp-event-min");
    expect(htmlEvents).toContain("Gol CognomeLungo10");
    expect(htmlEvents).toContain("Occhio alle ripartenze sul lato debole.");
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

  // ─── Schemi Campo Tattico: PDF singolo + Libro schemi ────────────────────
  const demoScheme = (name: string, extra: any = {}) => ({
    name,
    formation: "4-3-3",
    fieldType: "full",
    category: "Costruzione",
    notes: "Uscita dal basso: il mediano si abbassa tra i centrali.",
    fieldW: 343,
    fieldH: 343 * 1.55,
    players: [
      { x: 171, y: 484, label: "POR", color: "#1abc9c", team: "home" },
      { x: 51, y: 404, label: "TD", color: "#3498db", team: "home" },
      { x: 130, y: 404, label: "DC", color: "#3498db", team: "home" },
      { x: 171, y: 266, label: "MCD", color: "#f1c40f", team: "home" },
      { x: 171, y: 106, label: "PC", color: "#e74c3c", team: "home" },
      { x: 171, y: 60, label: "", color: "#e74c3c", team: "away" },
      { x: 140, y: 440, label: "⚽", color: "#ffffff", team: "ball" },
    ],
    lines: [
      { x1: 140, y1: 440, x2: 165, y2: 285, type: "arrow" },
      { x1: 51, y1: 404, x2: 60, y2: 200, type: "line" },
    ],
    fieldTexts: [{ x: 200, y: 300, text: "Terzo uomo" }],
    ...extra,
  });

  test("Schema singolo: pagina A4 con diagramma fedele, note e legenda", async () => {
    const html = await capture(() =>
      pdf.exportSchemePdf(header as any, demoScheme("Uscita dal basso 4-3-3") as any)
    );
    expect(html).toContain('data-pdf-pages="1"');
    expect(html).toContain("Uscita dal basso 4-3-3");
    expect(html).toContain("Campo Tattico");
    expect(html).toContain("4-3-3");
    expect(html).toContain("Costruzione");
    // Diagramma: pedine con etichetta, freccia rossa, linea tratteggiata, pallone, testo
    expect(html).toContain(">POR<");
    expect(html).toContain(">MCD<");
    expect(html).toContain("#ff6b6b");
    expect(html).toContain("stroke-dasharray");
    expect(html).toContain("⚽");
    expect(html).toContain("Terzo uomo");
    // Note del mister + righe guida
    expect(html).toContain("il mediano si abbassa tra i centrali");
    expect(html).toContain("repeating-linear-gradient");
    expect(html).toContain("MisterProLab");
  });

  test("Schema singolo: metà campo, note vuote con righe a mano, escaping", () => {
    const html = pdf.buildSchemePdfHtml(header as any, demoScheme('Corner <b>"speciale"</b>', {
      fieldType: "half", fieldH: 343 * 0.85, notes: null, category: null,
    }) as any);
    expect(html).toContain("Metà campo");
    expect(html).toContain("Corner &lt;b&gt;&quot;speciale&quot;&lt;/b&gt;");
    expect(html).not.toContain('<b>"speciale"</b>');
    expect(html).toContain("scheme-notes-body");
  });

  test("Libro schemi: copertina, indice con numeri di pagina, uno schema per pagina", async () => {
    const schemes = [
      demoScheme("Uscita dal basso"),
      demoScheme("Pressing alto", { fieldType: "threequarter", fieldH: 343 * 1.18, category: "Fase difensiva" }),
      demoScheme("Corner offensivo", { fieldType: "half", fieldH: 343 * 0.85, notes: null }),
    ];
    const html = await capture(() =>
      pdf.exportSchemiBookPdf(header as any, schemes as any, { dateLabel: "13 dicembre 2026", coachName: "Giacomo Rabà" })
    );
    // Copertina + indice + 3 schemi = 5 pagine
    expect(html).toContain('data-pdf-pages="5"');
    expect(html).toContain("book-cover");
    // Copertina minimal neutra: fondo bianco, niente verde a tutto campo
    expect(html).toContain(".book-cover { background: #fff;");
    expect(html).not.toContain("linear-gradient(160deg, #0E5A3C");
    expect(html).toContain("Libro");
    expect(html).toContain("3 schemi");
    expect(html).toContain("Mister Giacomo Rabà");
    expect(html).toContain("13 dicembre 2026");
    // Indice con pagine reali (schemi da pagina 3)
    expect(html).toContain("Indice");
    expect(html).toContain("book-index-row");
    for (const n of ["Uscita dal basso", "Pressing alto", "Corner offensivo"]) expect(html).toContain(n);
    expect(html).toContain("Pagina 3 di 5");
    expect(html).toContain("Pagina 5 di 5");
    // Interruzioni di pagina tra copertina/indice/schemi
    expect(html).toContain("page-break-after: always");
    const pageDivs = html.match(/class="scheme-page/g) ?? [];
    expect(pageDivs.length).toBe(5);
  });

  test("Libro schemi: molti schemi → indice su più pagine, numeri coerenti", () => {
    const schemes = Array.from({ length: 25 }, (_, i) => demoScheme(`Schema ${i + 1}`));
    const html = pdf.buildSchemiBookPdfHtml(header as any, schemes as any, { dateLabel: "13 dicembre 2026" });
    // Copertina + 2 indici (20+5) + 25 schemi = 28 pagine
    expect(html).toContain('data-pdf-pages="28"');
    expect(html).toContain("Pagina 28 di 28");
    expect(html).toContain("Schema 25");
  });
});
