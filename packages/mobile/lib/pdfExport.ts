/**
 * PDF Export — generates a real PDF file client-side (html2pdf.js on web,
 * expo-print on native) and downloads/shares it. The old browser-print flow
 * is kept only as a last-resort fallback if PDF generation fails.
 */
import { Platform } from "react-native";
import { comparePlayersBySurname, playerSurname, sortByJerseyNumber } from "./playerSort";

export interface PdfHeader {
  teamName: string;
  logoUrl?: string | null;
  title: string;
  subtitle?: string;
  accentColor?: string | null; // colore squadra: accenti nei PDF (filetti, nome, placeholder)
}

// Accenti PDF dal colore squadra: il filetto usa il colore pieno, i testi
// una variante scurita quanto basta per restare leggibili su bianco.
function pdfAccent(header: PdfHeader): { accent: string; accentText: string } {
  const raw = header.accentColor && /^#[0-9a-fA-F]{6}$/.test(header.accentColor) ? header.accentColor : "#0E5A3C";
  const n = parseInt(raw.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = () => {
    const f = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  let guard = 0;
  while (lum() > 0.18 && guard++ < 12) { r *= 0.82; g *= 0.82; b *= 0.82; }
  const accentText = "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  return { accent: raw, accentText };
}

function accentCss(header: PdfHeader): string {
  const { accent, accentText } = pdfAccent(header);
  return `
  /* Accenti colore squadra (personalizzazione) */
  .header-text .team-name { color: ${accentText}; }
  .header-divider { border-top-color: ${accentText}; }
  .logo-placeholder { background: ${accent}; color: #fff; }
  .fp-gold-rule { border-top-color: ${accent} !important; }
  .comandi-gold-rule { border-top-color: ${accent} !important; }
  .fp-logo-box .logo-placeholder, .comandi-logo-box .logo-placeholder { background: ${accent} !important; color: #fff !important; }
  #fitpage .fp-logo-box .logo-placeholder, #fitpage .comandi-logo-box .logo-placeholder, #fitpage .logo-placeholder { background: ${accent} !important; color: #fff !important; }
  .badge-comp { background: ${accentText}15; color: ${accentText}; border-color: ${accentText}40; }
  .comandi-foot .brand { color: ${accentText}; }
  .fp-team-name { color: ${accentText} !important; }
  .fp-vs-opp, .vs-opp { color: ${accentText} !important; }
  .bench-num, .rt-num { color: ${accentText}; }
  .roster-table thead th { background: ${accentText}; }
  .notes-box { border-left-color: ${accentText}; }
  .ex-num-circle { background: ${accentText}20; color: ${accentText}; }
  .total-bar { border-color: ${accentText}30; }
  .total-bar strong { color: ${accentText}; }
  .close-btn { background: ${accentText}; }
  .scheme-team { color: ${accentText}; }
  .scheme-gold-rule { border-top-color: ${accent} !important; }
  .scheme-badge-form { background: ${accentText}15; color: ${accentText}; border-color: ${accentText}40; }
  .scheme-foot .brand { color: ${accentText}; }
  .book-index-num { color: ${accentText}; }
  ${header.accentColor && /^#[0-9a-fA-F]{6}$/.test(header.accentColor) ? `
  /* Copertina Libro schemi: colore squadra solo come accento sottile */
  .book-cover { border-top-color: ${accent}; }
  .book-cover .cover-rule { border-top-color: ${accent}; }` : ""}
  `;
}

const escHtml = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeImgSrc = (v?: string | null) => { if(!v) return ""; if(v.trim().startsWith("<svg")) return escHtml(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(v)}`); return (/^data:image\//.test(v) || /^https:\/\//.test(v)) ? escHtml(v) : ""; };
// ─── Note lunghissime: wrapping + paginazione esplicita ──────────────────────
// Le note non devono MAI essere troncate: i box note usano min-height (mai
// height fissa + overflow:hidden) e, quando il testo supera lo spazio della
// prima pagina, viene spezzato a parole in pagine di continuazione A4.
// Il wrapping è conservativo (caratteri/riga stimati con margine): se in
// stampa una riga avvolge comunque di più, il box cresce invece di tagliare.
export interface PdfNoteLine {
  text: string;
  firstOfParagraph: boolean;
  endOfParagraph: boolean;
}

export function wrapPdfNoteLinesDetailed(text: string, charsPerLine: number): PdfNoteLine[] {
  const limit = Math.max(10, Math.floor(charsPerLine) || 10);
  const lines: PdfNoteLine[] = [];
  for (const paragraph of String(text ?? "").split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push({ text: "", firstOfParagraph: true, endOfParagraph: true });
      continue;
    }
    let current = "";
    let first = true;
    const push = (endOfParagraph: boolean) => {
      lines.push({ text: current, firstOfParagraph: first, endOfParagraph });
      first = false;
      current = "";
    };
    for (const rawWord of words) {
      // Parole lunghissime senza spazi: spezzate a forza, mai oltre il bordo.
      const pieces: string[] = [];
      for (let i = 0; i < rawWord.length; i += limit) pieces.push(rawWord.slice(i, i + limit));
      for (const word of pieces) {
        if (!current) current = word;
        else if (current.length + 1 + word.length <= limit) current += ` ${word}`;
        else { push(false); current = word; }
      }
    }
    push(true);
  }
  return lines;
}

export function wrapPdfNoteLines(text: string, charsPerLine: number): string[] {
  return wrapPdfNoteLinesDetailed(text, charsPerLine).map((l) => l.text);
}

/** Spezza le righe in chunk: primo chunk = spazio in prima pagina, poi pagine intere. */
export function paginatePdfNoteLines<T>(lines: T[], firstPageLines: number, continuationLines: number): T[][] {
  if (lines.length === 0) return [];
  const first = Math.max(1, Math.floor(firstPageLines) || 1);
  const cont = Math.max(1, Math.floor(continuationLines) || 1);
  const chunks: T[][] = [lines.slice(0, first)];
  for (let i = first; i < lines.length; i += cont) chunks.push(lines.slice(i, i + cont));
  return chunks;
}

// Ricostruisce il testo di un chunk (paragrafi separati da <br/>): il browser
// riavvolge naturalmente, i confini di pagina restano a parola intera.
function noteChunkHtml(lines: PdfNoteLine[], esc: (s: string) => string): string {
  const paragraphs: string[] = [];
  let current = "";
  for (const line of lines) {
    if (line.text) current += (current ? " " : "") + esc(line.text);
    if (line.endOfParagraph) { paragraphs.push(current); current = ""; }
  }
  if (current) paragraphs.push(current);
  return paragraphs.join("<br/>");
}

// Documenti a flusso (seduta/convocazione): un testo lunghissimo in un unico
// blocco verrebbe affettato dal canvas html2pdf anche a metà riga. Spezzato
// in blocchi con break-inside:avoid, la paginazione sposta il blocco intero
// alla pagina successiva. Testo normale = un solo blocco, markup invariato.
function chunkedTextHtml(
  text: string, className: string, charsPerLine: number, linesPerChunk: number,
  opts: { prefix?: string; style?: string } = {}
): string {
  const lines = wrapPdfNoteLinesDetailed(text.trim(), charsPerLine);
  const chunks = paginatePdfNoteLines(lines, linesPerChunk, linesPerChunk);
  return chunks.map((chunk, i) =>
    `<div class="${className}${chunks.length > 1 ? " pdf-text-chunk" : ""}"${opts.style && i === chunks.length - 1 ? ` style="${opts.style}"` : ""}>${i === 0 && opts.prefix ? escHtml(opts.prefix) : ""}${noteChunkHtml(chunk, escHtml)}</div>`
  ).join("");
}

// Pagina di continuazione A4 per Comandi/Foglio Partita (larghezza utile
// 718px come il fit-page): salto pagina esplicito, box rigato che riempie
// la pagina e può crescere (min-height) senza mai tagliare testo.
const PDF_CONT_CSS = `
  .pdf-cont-page { width: 718px; min-height: 1040px; position: relative; page-break-before: always; break-before: page; }
  .pdf-cont-kicker { font-size: 11px; font-weight: 800; letter-spacing: 1.6px; text-transform: uppercase; color: #888; }
  .pdf-cont-title { font-size: 24px; font-weight: 900; color: #111; margin-top: 2px; overflow-wrap: anywhere; }
  .pdf-cont-rule { border: none; border-top: 3px solid #D4AF37; margin: 10px 0 14px; }
  .pdf-cont-section-title { background: #e8e8e8; color: #111; border: 1.5px solid #111; border-bottom: none; font-size: 13.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; padding: 5px 9px; }
  .pdf-cont-notes-body { border: 1.5px solid #111; padding: 2px 10px; color: #111; overflow: visible; overflow-wrap: anywhere; }
  .pdf-cont-foot { position: absolute; left: 0; right: 0; bottom: 8px; font-size: 9.5px; color: #888; text-align: right; }
  .pdf-cont-foot .brand { color: #0E5A3C; font-weight: 800; }
`;

function continuationPagesHtml(opts: {
  kicker: string;
  title: string;
  sectionTitle: string;
  chunksHtml: string[];
  chunkLineCounts: number[];
  notesLinePx: number;
  fontPx: number;
  foot: string;
}): string {
  const esc = escHtml;
  return opts.chunksHtml.map((chunkHtml, i) => `
    <div class="pdf-cont-page">
      <div class="pdf-cont-kicker">${esc(opts.kicker)}</div>
      <div class="pdf-cont-title">${esc(opts.title)}</div>
      <hr class="pdf-cont-rule" />
      <div class="pdf-cont-section-title">${esc(opts.sectionTitle)}${opts.chunksHtml.length > 1 ? ` (${i + 1}/${opts.chunksHtml.length})` : ""}</div>
      <div class="pdf-cont-notes-body" style="font-size:${opts.fontPx}px;line-height:${opts.notesLinePx}px;min-height:${Math.max(opts.chunkLineCounts[i] ?? 0, Math.floor(880 / opts.notesLinePx)) * opts.notesLinePx + 6}px;background:repeating-linear-gradient(to bottom, transparent 0, transparent ${opts.notesLinePx - 1}px, #c9c9c9 ${opts.notesLinePx - 1}px, #c9c9c9 ${opts.notesLinePx}px)">${chunkHtml}</div>
      <div class="pdf-cont-foot">${esc(opts.foot)} · <span class="brand">MisterProLab</span> CoachBoard</div>
    </div>`).join("");
}

function logoHtml(logoUrl?: string | null, teamName?: string) {
  if (!logoUrl || !safeImgSrc(logoUrl)) return `<div class="logo-placeholder">${escHtml((teamName ?? "").charAt(0).toUpperCase())}</div>`;
  return `<img src="${safeImgSrc(logoUrl)}" class="logo-img" alt="logo" />`;
}

function headerHtml(h: PdfHeader) {
  return `
  <div class="pdf-header">
    <div class="header-left">
      ${logoHtml(h.logoUrl, h.teamName)}
      <div class="header-text">
        <div class="team-name">${escHtml(h.teamName || "MisterProLab")}</div>
        <div class="doc-title">${escHtml(h.title)}</div>
        ${h.subtitle ? `<div class="doc-subtitle">${escHtml(h.subtitle)}</div>` : ""}
      </div>
    </div>
    <div class="header-brand">
      <img src="/icon-192.png" class="brand-logo" alt="MisterProLab" onerror="this.style.display='none'" />
    </div>
  </div>
  <hr class="header-divider" />`;
}

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; background: #fff; color: #1a1a1a; font-size: 13px; padding: 20px 24px; }
  
  .pdf-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  .header-left { display: flex; align-items: center; gap: 12px; }
  .logo-placeholder { width: 120px; height: 120px; border-radius: 60px; background: #0E5A3C; color: #D4AF37; font-size: 54px; font-weight: 900; display: flex; align-items: center; justify-content: center; }
  .logo-img { width: 120px; height: 120px; border-radius: 14px; object-fit: contain; }
  .header-text .team-name { font-size: 22px; font-weight: 900; color: #0E5A3C; }
  .header-text .doc-title { font-size: 13px; font-weight: 600; color: #555; margin-top: 2px; }
  .header-text .doc-subtitle { font-size: 12px; color: #888; margin-top: 2px; }
  .brand-logo { height: 34px; opacity: 0.5; }
  .header-divider { border: none; border-top: 2px solid #0E5A3C; margin-bottom: 14px; }
  .close-bar { text-align:right; margin-bottom:8px; }
  .close-btn { background:#0E5A3C; color:#fff; border:none; border-radius:8px; padding:6px 18px; font-size:13px; font-weight:700; cursor:pointer; }
  @media print { .close-bar { display:none; } }

  /* Match riepilogo */
  .match-meta { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; align-items: center; }
  .badge { border-radius: 6px; padding: 3px 10px; font-size: 11px; font-weight: 700; display: inline-block; }
  .badge-comp { background: #0E5A3C15; color: #0E5A3C; border: 1px solid #0E5A3C40; }
  .badge-home { background: #d4edda; color: #155724; border: 1px solid #c3e6cb; }
  .badge-away { background: #fff3cd; color: #856404; border: 1px solid #ffeeba; }
  .badge-form { background: #e8f4f8; color: #0c5460; border: 1px solid #bee5eb; }
  .vs-title { font-size: 18px; font-weight: 900; color: #1a1a1a; }
  .vs-opp { color: #0E5A3C; }
  .meta-detail { font-size: 12px; color: #666; }

  /* Pitch SVG */
  .pitch-wrap { display: flex; justify-content: center; margin: 10px 0; }
  
  /* Tabella giocatori */
  .players-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin: 8px 0; }
  .player-row { display: flex; align-items: center; gap: 7px; padding: 4px 8px; border-radius: 6px; background: #f8f8f8; }
  .player-dot { width: 10px; height: 10px; border-radius: 5px; flex-shrink: 0; }
  .player-name { font-size: 11px; font-weight: 600; color: #333; }
  .player-role { font-size: 9px; color: #888; margin-left: 2px; }
  .captain-badge { font-size: 9px; background: #D4AF37; color: #fff; border-radius: 3px; padding: 0 3px; margin-left: 3px; }

  /* Panchina */
  .section-label { font-size: 10px; font-weight: 700; color: #888; text-transform: uppercase; letter-spacing: 0.8px; margin: 10px 0 5px; }
  .bench-grid { display: flex; flex-wrap: wrap; gap: 4px; }
  .bench-chip { display: flex; align-items: center; gap: 5px; padding: 3px 8px; background: #f0f0f0; border-radius: 12px; font-size: 11px; }
  .bench-num { font-weight: 800; color: #0E5A3C; }

  /* Specialisti */
  .spec-table { width: 100%; border-collapse: collapse; margin: 8px 0; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden; }
  .spec-table td { padding: 6px 10px; border-bottom: 1px solid #f0f0f0; font-size: 12px; vertical-align: middle; }
  .spec-table tr:last-child td { border-bottom: none; }
  .spec-label { font-weight: 700; color: #555; width: 35%; }
  .spec-val { color: #1a1a1a; font-weight: 600; overflow-wrap: anywhere; }
  .spec-table tr:nth-child(even) td { background: #fafafa; }

  /* Rosa */
  .roster-table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 4px; }
  .roster-table thead th { background: #0E5A3C; color: #fff; font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; text-align: left; padding: 7px 8px; }
  .roster-table thead th:first-child { border-radius: 6px 0 0 0; }
  .roster-table thead th:last-child { border-radius: 0 6px 0 0; }
  .roster-table tbody td { padding: 6px 8px; font-size: 11px; color: #333; border-bottom: 1px solid #ededed; vertical-align: middle; overflow-wrap: break-word; }
  .roster-table tbody tr { page-break-inside: avoid; }
  .rt-group-row td { background: #f4f6f5 !important; padding: 6px 8px !important; border-bottom: 1px solid #e2e2e2; }
  .rt-group-name { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: #444; }
  .rt-group-count { font-size: 9px; font-weight: 700; color: #fff; background: #999; border-radius: 8px; padding: 1px 6px; margin-left: 6px; }
  .rt-num { text-align: center; font-weight: 800; color: #0E5A3C; font-variant-numeric: tabular-nums; }
  .rt-name { font-weight: 700; color: #1a1a1a; }
  .rt-c { text-align: center; }
  .rt-tag { display: inline-block; font-size: 9px; font-weight: 800; letter-spacing: 0.3px; border: 1px solid #ddd; border-radius: 4px; padding: 1px 6px; }
  .rt-tag-sec { color: #777; background: #f5f5f5; border-color: #e2e2e2; font-weight: 700; }
  .rt-notes { font-size: 10px; color: #777; font-style: italic; line-height: 1.35; white-space: pre-wrap; overflow-wrap: anywhere; }
  .rt-dim { color: #bbb; }
  .rt-footer { margin-top: 10px; font-size: 10.5px; color: #666; text-align: right; }

  /* Note */
  .notes-box { background: #f9f9f9; border-left: 3px solid #0E5A3C; border-radius: 0 6px 6px 0; padding: 8px 12px; margin-top: 10px; font-size: 12px; color: #444; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .pdf-text-chunk { page-break-inside: avoid; break-inside: avoid; }
  .notes-label { font-size: 10px; font-weight: 700; color: #888; text-transform: uppercase; margin-bottom: 4px; }

  /* Seduta */
  .session-title { font-size: 20px; font-weight: 900; margin-bottom: 6px; }
  .session-meta { display: flex; gap: 16px; margin-bottom: 12px; font-size: 12px; color: #666; }
  .ex-card { display: flex; gap: 10px; padding: 8px 10px; border: 1px solid #e8e8e8; border-radius: 8px; margin-bottom: 6px; }
  .ex-num-circle { width: 28px; height: 28px; border-radius: 14px; background: #0E5A3C20; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 800; color: #0E5A3C; flex-shrink: 0; }
  .ex-name { font-size: 13px; font-weight: 700; margin-bottom: 3px; overflow-wrap: anywhere; }
  .ex-cat { display: inline-block; font-size: 10px; font-weight: 700; border: 1px solid; border-radius: 5px; padding: 1px 7px; margin-bottom: 4px; }
  .ex-meta { font-size: 11px; color: #888; }
  .ex-notes { font-size: 11px; color: #999; font-style: italic; margin-top: 2px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .ex-desc { font-size: 11.5px; color: #333; line-height: 1.45; margin-top: 4px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .ex-diagram { width: 150px; height: 110px; object-fit: contain; border: 1px solid #e5e5e5; border-radius: 8px; flex-shrink: 0; background: #f7faf8; }
  .ex-card { page-break-inside: avoid; }
  .total-bar { display: flex; align-items: center; gap: 8px; background: #f0f7f3; border: 1px solid #0E5A3C30; border-radius: 8px; padding: 10px 14px; margin-top: 10px; font-size: 13px; color: #555; }
  .total-bar strong { color: #0E5A3C; }

  /* Convocazione */
  .conv-section { margin-bottom: 12px; }
  .conv-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }

  /* Campo tattico */
  .tactical-img { width: 100%; max-width: 500px; display: block; margin: 0 auto 12px; border-radius: 10px; }

  @media print {
    body { padding: 10px 16px; }
    @page { margin: 10mm; size: A4 portrait; }
  }
`;

// ─── Riepilogo partita ────────────────────────────────────────────────────────
export interface MatchPdfData {
  opponent: string;
  date: string;
  time?: string;
  venue?: string;
  homeAway: "home" | "away";
  competition?: string;
  formation: string;
  starters: Array<{
    name: string;
    firstName?: string | null;
    lastName?: string | null;
    nameOrder?: string | null;
    number: number | string;
    role: string;
    posRole: string;
    isCaptain?: boolean;
    isViceCaptain?: boolean;
    posX?: number | null;
    posY?: number | null;
  }>;
  bench: Array<{ name: string; firstName?: string | null; lastName?: string | null; nameOrder?: string | null; number: number | string; role: string }>;
  captain?: string;
  viceCaptain?: string;
  cornerTakers?: string[];
  freekickTakers?: string[];
  penaltyTakers?: string[];
  wallPlayers?: string[];
  notes?: string;
  /** Eventi registrati già formattati (gol, cambi, cartellini), uno per riga */
  events?: string[];
}

const ROLE_COLORS: Record<string, string> = {
  portiere: "#1abc9c", difensore: "#3498db", centrocampista: "#f1c40f", attaccante: "#e74c3c",
};

function pitchSvg(starters: MatchPdfData["starters"], formation: string, W = 318, H = 440): string {
  // viewBox logico 260x360: il campo viene scalato alla dimensione del layout,
  // così gettoni, numeri e cognomi restano proporzionati e leggibili in stampa.
  const VW = 260; const VH = 360;
  const lines = formation.split("-").map(Number);

  function spreadX(n: number): number[] {
    if (n === 1) return [50];
    const pad = n >= 5 ? 8 : n === 4 ? 10 : n === 3 ? 14 : 20;
    return Array.from({ length: n }, (_, i) => pad + (i / (n - 1)) * (100 - pad * 2));
  }
  function lineYs(numLines: number): number[] {
    const bands: Record<number, number[]> = { 1: [42], 2: [64, 26], 3: [66, 44, 22], 4: [68, 52, 36, 18] };
    return bands[numLines] ?? Array.from({ length: numLines }, (_, i) => 68 - (i / (numLines - 1)) * 50);
  }

  const positions: Array<{ x: number; y: number }> = [{ x: 50, y: 88 }];
  const ys = lineYs(lines.length);
  lines.forEach((count, li) => {
    spreadX(count).forEach(x => positions.push({ x, y: ys[li] }));
  });

  const stripes = Array.from({ length: 8 }, (_, i) =>
    `<rect x="0" y="${i * VH / 8}" width="${VW}" height="${VH / 8}" fill="${i % 2 === 0 ? "#1a472a" : "#1e5230"}" />`
  ).join("");
  const lc = "rgba(255,255,255,0.45)";
  const fieldLines = `
    <rect x="8" y="8" width="${VW - 16}" height="${VH - 16}" fill="none" stroke="${lc}" stroke-width="1.5" rx="3"/>
    <line x1="8" y1="${VH / 2}" x2="${VW - 8}" y2="${VH / 2}" stroke="${lc}" stroke-width="1.2"/>
    <circle cx="${VW / 2}" cy="${VH / 2}" r="${VW * 0.13}" fill="none" stroke="${lc}" stroke-width="1.2"/>
    <circle cx="${VW / 2}" cy="${VH / 2}" r="2" fill="${lc}"/>
    <rect x="${VW * 0.22}" y="8" width="${VW * 0.56}" height="${VH * 0.18}" fill="none" stroke="${lc}" stroke-width="1.2"/>
    <rect x="${VW * 0.36}" y="8" width="${VW * 0.28}" height="${VH * 0.08}" fill="none" stroke="${lc}" stroke-width="1.2"/>
    <circle cx="${VW / 2}" cy="${VH * 0.135}" r="1.8" fill="${lc}"/>
    <rect x="${VW * 0.22}" y="${VH - 8 - VH * 0.18}" width="${VW * 0.56}" height="${VH * 0.18}" fill="none" stroke="${lc}" stroke-width="1.2"/>
    <rect x="${VW * 0.36}" y="${VH - 8 - VH * 0.08}" width="${VW * 0.28}" height="${VH * 0.08}" fill="none" stroke="${lc}" stroke-width="1.2"/>
    <circle cx="${VW / 2}" cy="${VH * 0.865}" r="1.8" fill="${lc}"/>
  `;

  const tokens = starters.map((p, i) => {
    const pos = (p.posX != null && p.posY != null) ? { x: p.posX, y: p.posY } : (positions[i] ?? { x: 50, y: 50 });
    const px = (pos.x / 100) * VW;
    const py = (pos.y / 100) * VH;
    const color = ROLE_COLORS[p.role] ?? "#888";
    const surname = (playerSurname(p) || "?").substring(0, 11);
    const role = (p.posRole ?? "").substring(0, 4);
    const labelW = Math.max(30, surname.length * 5.4 + 8);
    const labelX = Math.min(Math.max(px - labelW / 2, 2), VW - labelW - 2);
    const labelY = Math.min(py + 15, VH - 24);
    const capMark = p.isCaptain ? `<circle cx="${px + 11}" cy="${py - 11}" r="5" fill="#D4AF37" stroke="#111" stroke-width="0.8"/><text x="${px + 11}" y="${py - 8.3}" text-anchor="middle" font-size="6.5" fill="#111" font-weight="900">C</text>` : "";
    return `
      <circle cx="${px}" cy="${py}" r="13" fill="${color}" stroke="#fff" stroke-width="1.8"/>
      <text x="${px}" y="${py + 3.5}" text-anchor="middle" font-size="9.5" font-weight="900" fill="#fff">${escHtml(p.number)}</text>
      <rect x="${labelX}" y="${labelY}" width="${labelW}" height="21" rx="3" fill="rgba(0,0,0,0.72)"/>
      <text x="${px}" y="${labelY + 9.5}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#fff">${escHtml(surname)}</text>
      ${role ? `<text x="${px}" y="${labelY + 18}" text-anchor="middle" font-size="6.5" font-weight="800" fill="#D4AF37">${escHtml(role)}</text>` : ""}
      ${capMark}
    `;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${VW} ${VH}" style="border-radius:10px;overflow:hidden;display:block">
    ${stripes}${fieldLines}${tokens}
  </svg>`;
}

// ─── Layout Foglio Partita: budget verticale A4 ───────────────────────────────
// La pagina deve riempirsi (~92–95% dell'altezza utile) senza mai traboccare:
// campo più grande, righe titolari distribuite sull'altezza del campo e la
// sezione Note/eventi che assorbe lo spazio residuo con righe da scrivere.
export interface MatchLayout {
  tier: number;
  pitchW: number;
  pitchH: number;
  playerFontPx: number;
  playerRowMinH: number;
  chipFontPx: number;
  specFontPx: number;
  specPadPx: number;
  notesLinePx: number;
  notesLines: number; // righe del box note in PRIMA pagina
  notesBodyPx: number;
  textLines: number; // righe totali eventi+note (wrapping conservativo)
  notesAvailLines: number; // righe note che stanno nel budget di prima pagina
  notesOverflow: boolean; // true: il resto va in pagine di continuazione
  estHeightPx: number; // altezza stimata della sola prima pagina
}

const MATCH_TIERS = [
  { pitchH: 432, playerFontPx: 14, chipFontPx: 12.5, specFontPx: 13.5, specPadPx: 6, notesLinePx: 27 },
  { pitchH: 428, playerFontPx: 13.5, chipFontPx: 12, specFontPx: 13, specPadPx: 7, notesLinePx: 25 },
  { pitchH: 404, playerFontPx: 13, chipFontPx: 11.5, specFontPx: 12.5, specPadPx: 6, notesLinePx: 23 },
  { pitchH: 380, playerFontPx: 12.5, chipFontPx: 11, specFontPx: 12, specPadPx: 5, notesLinePx: 21 },
];

// Altezza utile: FIT_H (1047px) meno margine di sicurezza.
const MATCH_BUDGET_PX = 1000;

// Righe eventi+note già avvolte (font note 13.5px su ~695px utili, stima
// conservativa): la stessa lista guida layout, prima pagina e continuazioni,
// così nessuna riga può perdersi tra stima e stampa.
export interface MatchNoteLine extends PdfNoteLine { kind: "event" | "notes" }
export function buildMatchNoteLines(match: MatchPdfData): MatchNoteLine[] {
  const chars = Math.floor(695 / (13.5 * 0.56)); // 91
  const lines: MatchNoteLine[] = [];
  for (const e of (match.events ?? []).filter((x) => x.trim().length > 0))
    for (const l of wrapPdfNoteLinesDetailed(e.trim(), chars)) lines.push({ ...l, kind: "event" });
  const notesText = (match.notes ?? "").trim();
  if (notesText)
    for (const l of wrapPdfNoteLinesDetailed(notesText, chars)) lines.push({ ...l, kind: "notes" });
  return lines;
}

function matchNoteChunkHtml(lines: MatchNoteLine[], esc: (v: string) => string): string {
  let html = "";
  let open = false;
  lines.forEach((line, i) => {
    const start = i === 0 || line.firstOfParagraph || lines[i - 1].kind !== line.kind;
    if (start) {
      if (open) html += "</div>";
      open = true;
      html += line.kind === "event" ? '<div class="fp-event-line">' : '<div class="fp-notes-text">';
      const m = line.kind === "event" && line.firstOfParagraph
        ? line.text.match(/^(\d{1,3}'(?:\+\d{1,2})?)\s+(.*)$/) : null;
      html += m ? `<span class="fp-event-min">${esc(m[1])}</span> ${esc(m[2])}` : (esc(line.text) || "&nbsp;");
    } else {
      html += ` ${esc(line.text)}`;
    }
    if (line.endOfParagraph) { html += "</div>"; open = false; }
  });
  if (open) html += "</div>";
  return html;
}

export function computeMatchLayout(match: MatchPdfData): MatchLayout {
  const surnameOf = (pl: any) => playerSurname(pl) || "?";
  const textLines = buildMatchNoteLines(match).length;

  const estFor = (t: (typeof MATCH_TIERS)[number]) => {
    const pitchW = Math.round(t.pitchH * 260 / 360);
    const rightW = 718 - pitchW - 16;
    const starterRows = Math.max(1, Math.ceil(match.starters.length / 2));
    const textH = t.playerFontPx * 1.3 + 15;
    let benchH = 0;
    if (match.bench.length > 0) {
      const chipWs = match.bench.map((p) => 36 + surnameOf(p).length * t.chipFontPx * 0.62);
      let rows = 1; let acc = 0;
      for (const w of chipWs) {
        if (acc + w > rightW && acc > 0) { rows++; acc = 0; }
        acc += w + 5;
      }
      const chipH = t.chipFontPx * 1.3 + 12;
      benchH = 30 + rows * chipH + (rows - 1) * 5;
    }
    const rowsAvail = t.pitchH - 30 - benchH - (starterRows - 1) * 5;
    const playerRowMinH = Math.max(
      Math.round(textH + 8),
      Math.min(58, Math.floor(rowsAvail / starterRows))
    );
    const rightH = 30 + starterRows * playerRowMinH + (starterRows - 1) * 5 + benchH;
    const mainH = Math.max(t.pitchH, rightH);

    const headerH = 82;
    const metaH = 38;
    // Specialisti: valori lunghi avvolgono su più righe, vanno conteggiati.
    const specValues = [match.captain, match.viceCaptain, match.cornerTakers?.join(", "),
      match.freekickTakers?.join(", "), match.penaltyTakers?.join(", "), match.wallPlayers?.join(", ")];
    const specH = 30 + specValues.reduce((n, v) =>
      n + Math.max(1, Math.ceil((v || "—").length / 52)) * (t.specFontPx * 1.3) + 2 * t.specPadPx + 1, 0);
    const notesTitleH = 30;
    const footH = 20;
    const gapsH = 34;
    const nonNotes = headerH + metaH + mainH + specH + notesTitleH + footH + gapsH;
    const availLines = Math.floor((MATCH_BUDGET_PX - nonNotes - 6) / t.notesLinePx);
    // 1 pagina se il testo sta nel budget: oltre, paginazione in continuazione.
    const overflow = textLines > availLines;
    const notesLines = overflow
      ? Math.max(1, availLines)
      : Math.max(Math.max(textLines, 4), availLines);
    const notesBodyPx = notesLines * t.notesLinePx + 6;
    return { pitchW, playerRowMinH, availLines, overflow, notesLines, notesBodyPx, total: nonNotes + notesBodyPx };
  };

  const toLayout = (i: number, e: ReturnType<typeof estFor>): MatchLayout => {
    const t = MATCH_TIERS[i];
    return { tier: i, pitchW: e.pitchW, pitchH: t.pitchH, playerFontPx: t.playerFontPx, playerRowMinH: e.playerRowMinH, chipFontPx: t.chipFontPx, specFontPx: t.specFontPx, specPadPx: t.specPadPx, notesLinePx: t.notesLinePx, notesLines: e.notesLines, notesBodyPx: e.notesBodyPx, textLines, notesAvailLines: e.availLines, notesOverflow: e.overflow, estHeightPx: Math.round(e.total) };
  };

  // Prima scelta: densità più leggibile che tiene TUTTO in una pagina.
  for (let i = 0; i < MATCH_TIERS.length; i++) {
    const e = estFor(MATCH_TIERS[i]);
    if (!e.overflow && e.total <= MATCH_BUDGET_PX + 6) return toLayout(i, e);
  }
  // Note estreme: meglio 2+ pagine leggibili che una pagina tagliata/piccola.
  // Torna alla densità più leggibile che lascia almeno 4 righe note in prima
  // pagina; il resto va nelle pagine di continuazione.
  for (let i = 0; i < MATCH_TIERS.length; i++) {
    const e = estFor(MATCH_TIERS[i]);
    if (e.availLines >= 4) return toLayout(i, e);
  }
  const last = MATCH_TIERS.length - 1;
  return toLayout(last, estFor(MATCH_TIERS[last]));
}

export function buildMatchPdfHtml(header: PdfHeader, match: MatchPdfData): string {
  const esc = (v: string) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const fmtDate = (d: string) => {
    const [y, m, day] = String(d).split("-"); return day && m && y ? `${day}/${m}/${y}` : String(d);
  };
  const homeAwayLabel = match.homeAway === "home" ? "CASA" : "TRASFERTA";
  const homeAwayClass = match.homeAway === "home" ? "badge-home" : "badge-away";
  const L = computeMatchLayout(match);

  // Foglio partita: titolari e panchina in ordine di numero maglia crescente
  // (senza numero in fondo, pari numero → cognome). Il campo usa le coordinate
  // di ciascun giocatore, quindi l'ordinamento non sposta nessuno sul pitch.
  const canonical = (p: any) => [p.firstName, p.lastName].filter(Boolean).join(" ") || p.name;
  const sortedStarters = sortByJerseyNumber(match.starters, (p) => p.number, canonical);
  const sortedBench = sortByJerseyNumber(match.bench, (p) => p.number, canonical);

  const startersHtml = sortedStarters.map(p => `
    <div class="fp-player-row">
      <div class="fp-player-num" style="background:${ROLE_COLORS[p.role] ?? "#888"}">${esc(String(p.number))}</div>
      <div class="fp-player-text">
        <div class="fp-player-name">${esc(p.name)}</div>
        <div class="fp-player-sub"><span class="fp-player-role">${esc(p.posRole ?? "")}</span>${p.isCaptain ? `<span class="captain-badge">C</span>` : ""}${p.isViceCaptain ? `<span class="captain-badge" style="background:#aaa">VC</span>` : ""}</div>
      </div>
    </div>`).join("");

  const benchHtml = sortedBench.map(p => `
    <div class="fp-bench-chip">
      <span class="bench-num">${esc(String(p.number))}</span>
      <span>${esc(playerSurname(p) || "?")}</span>
    </div>`).join("");

  const specRows = [
    ["👑 Capitano", match.captain || "—"],
    ["⭐ V.Capitano", match.viceCaptain || "—"],
    ["🚩 Angoli", match.cornerTakers?.join(", ") || "—"],
    ["🎯 Punizioni", match.freekickTakers?.join(", ") || "—"],
    ["⚽ Rigori", match.penaltyTakers?.join(", ") || "—"],
    ["🧱 Barriera", match.wallPlayers?.join(", ") || "—"],
  ];

  // Note partita / eventi: eventi e note stampati, spazio residuo con righe
  // a mano. Se il testo è estremo, la prima pagina ne ospita quante righe
  // stanno nel budget e il resto continua in pagine A4 dedicate: mai tagliato.
  const noteLines = buildMatchNoteLines(match);
  const noteChunks = L.notesOverflow
    ? paginatePdfNoteLines(noteLines, L.notesLines, Math.floor(880 / L.notesLinePx))
    : [noteLines];
  const notesFirstHtml = matchNoteChunkHtml(noteChunks[0] ?? [], esc);
  const notesContHtml = noteChunks.length > 1 ? continuationPagesHtml({
    kicker: "Foglio Partita",
    title: `vs ${match.opponent}`,
    sectionTitle: "Note partita / eventi (continua)",
    chunksHtml: noteChunks.slice(1).map((c) => matchNoteChunkHtml(c, esc)),
    chunkLineCounts: noteChunks.slice(1).map((c) => c.length),
    notesLinePx: L.notesLinePx,
    fontPx: 13.5,
    foot: "Foglio Partita",
  }) : "";

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Foglio Partita</title><style>${BASE_CSS}${FIT_PAGE_CSS}${PDF_CONT_CSS}${accentCss(header)}
  /* Foglio Partita: pagina piena, stile neutro coerente con i Comandi —
     campo grande, righe leggibili da panchina, eventi/note in fondo. */
  body { color:#111; }
  .fp-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:4px; }
  .fp-header-left { display:flex; align-items:center; gap:14px; }
  .fp-logo-box { width:140px; height:56px; flex-shrink:0; display:flex; align-items:center; justify-content:flex-start; }
  .fp-logo-box .logo-img { height:56px !important; width:auto !important; max-width:140px !important; object-fit:contain !important; border-radius:6px !important; }
  .fp-logo-box .logo-placeholder { width:56px !important; height:56px !important; border-radius:28px !important; font-size:26px !important; background:#0E5A3C !important; color:#D4AF37 !important; }
  .fp-team-name { font-size:24px; font-weight:900; color:#0E5A3C; }
  .fp-doc-title { font-size:14px; font-weight:600; color:#555; margin-top:2px; }
  .fp-doc-subtitle { font-size:12.5px; color:#888; margin-top:2px; }
  .fp-gold-rule { border:none; border-top:3px solid #D4AF37; margin:2px 0 10px; }
  .fp-meta { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px; align-items:center; }
  .fp-meta .badge { font-size:12px; padding:4px 12px; }
  .fp-vs-title { font-size:20px; font-weight:900; color:#1a1a1a; }
  .fp-vs-opp { color:#0E5A3C; }
  .fp-meta-detail { font-size:13px; color:#555; }
  .fp-main { display:flex; gap:16px; align-items:flex-start; }
  .fp-section-title { background:#e8e8e8; color:#111; border:1.5px solid #111; font-size:13px; font-weight:900; text-transform:uppercase; letter-spacing:0.5px; padding:5px 9px; margin-bottom:6px; }
  .fp-players-grid { display:grid; grid-template-columns:1fr 1fr; gap:5px; }
  .fp-player-row { display:flex; align-items:center; gap:8px; padding:4px 8px; border:1px solid #d9d9d9; border-radius:6px; background:#fafafa; min-height:${L.playerRowMinH}px; }
  .fp-player-num { width:28px; height:28px; border-radius:14px; display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:900; color:#fff; flex-shrink:0; }
  .fp-player-text { min-width:0; }
  .fp-player-name { font-size:${L.playerFontPx}px; font-weight:700; color:#1a1a1a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; line-height:1.3; }
  .fp-player-sub { display:flex; align-items:center; gap:4px; margin-top:1px; }
  .fp-player-role { font-size:10.5px; color:#888; font-weight:800; letter-spacing:0.4px; }
  .fp-bench-grid { display:flex; flex-wrap:wrap; gap:5px; }
  .fp-bench-chip { display:flex; align-items:center; gap:6px; padding:5px 10px; background:#f4f4f4; border:1px solid #ddd; border-radius:14px; font-size:${L.chipFontPx}px; font-weight:600; color:#222; }
  .fp-spec-table { width:100%; border-collapse:collapse; border:1.5px solid #111; }
  .fp-spec-table td { padding:${L.specPadPx}px 10px; border-bottom:1px solid #d9d9d9; font-size:${L.specFontPx}px; vertical-align:middle; }
  .fp-spec-table tr:last-child td { border-bottom:none; }
  .fp-spec-label { font-weight:800; color:#333; width:32%; text-transform:uppercase; font-size:12px !important; letter-spacing:0.3px; }
  .fp-spec-val { color:#111; font-weight:700; }
  .fp-spec-table tr:nth-child(even) td { background:#fafafa; }
  .fp-notes-body { border:1.5px solid #111; padding:2px 10px; font-size:13.5px; line-height:${L.notesLinePx}px; color:#111; min-height:${L.notesBodyPx}px; overflow:visible; overflow-wrap:anywhere; background:repeating-linear-gradient(to bottom, transparent 0, transparent ${L.notesLinePx - 1}px, #c9c9c9 ${L.notesLinePx - 1}px, #c9c9c9 ${L.notesLinePx}px); }
  .fp-event-min { font-weight:900; color:#0E5A3C; }
  .fp-foot { margin-top:6px; font-size:9.5px; color:#888; text-align:right; }
  .fp-foot .brand { color:#0E5A3C; font-weight:800; }
  </style></head><body>
    <div id="fitwrap"${notesContHtml ? ' style="height:auto;overflow:visible"' : ""}><div id="fitpage">
    <div class="fp-header">
      <div class="fp-header-left">
        <div class="fp-logo-box">${logoHtml(header.logoUrl, header.teamName)}</div>
        <div>
          <div class="fp-team-name">${esc(header.teamName || "MisterProLab")}</div>
          <div class="fp-doc-title">${esc(header.title)}</div>
          ${header.subtitle ? `<div class="fp-doc-subtitle">${esc(header.subtitle)}</div>` : ""}
        </div>
      </div>
      <div class="header-brand">
        <img src="/icon-192.png" class="brand-logo" alt="MisterProLab" onerror="this.style.display='none'" />
      </div>
    </div>
    <hr class="fp-gold-rule" />
    <div class="fp-meta">
      ${match.competition ? `<span class="badge badge-comp">${esc(match.competition.toUpperCase())}</span>` : ""}
      <span class="fp-vs-title">vs <span class="fp-vs-opp">${esc(match.opponent)}</span></span>
      <span class="fp-meta-detail">${fmtDate(match.date)}${match.time ? `  ${esc(match.time)}` : ""}</span>
      ${match.venue ? `<span class="fp-meta-detail">📍 ${esc(match.venue)}</span>` : ""}
      <span class="badge ${homeAwayClass}">${homeAwayLabel}</span>
      <span class="badge badge-form">${esc(match.formation)}</span>
    </div>

    <div class="fp-main">
      <div style="flex-shrink:0">${pitchSvg(match.starters, match.formation, L.pitchW, L.pitchH)}</div>
      <div style="flex:1;min-width:0">
        <div class="fp-section-title">Titolari</div>
        <div class="fp-players-grid">${startersHtml}</div>
        ${match.bench.length > 0 ? `<div class="fp-section-title" style="margin-top:10px">Panchina</div><div class="fp-bench-grid">${benchHtml}</div>` : ""}
      </div>
    </div>

    <div class="fp-section-title" style="margin-top:12px">Specialisti</div>
    <table class="fp-spec-table">
      ${specRows.map(([l, v]) => `<tr><td class="fp-spec-label">${l}</td><td class="fp-spec-val">${esc(v)}</td></tr>`).join("")}
    </table>

    <div class="fp-section-title" style="margin-top:12px">Note partita / eventi</div>
    <div class="fp-notes-body">${notesFirstHtml}</div>
    <div class="fp-foot">Foglio Partita · <span class="brand">MisterProLab</span> CoachBoard</div>
    </div></div>
    ${notesContHtml}
    ${FIT_PAGE_SCRIPT}
  </body></html>`;

  return html;
}

export function exportMatchPdf(header: PdfHeader, match: MatchPdfData) {
  _printHtml(buildMatchPdfHtml(header, match), `Foglio Partita vs ${match.opponent}`);
}

// ─── Seduta di allenamento ────────────────────────────────────────────────────
export interface SessionPdfData {
  title: string;
  date: string;
  duration: number;
  notes?: string;
  exercises: Array<{
    order: number;
    name: string;
    category: string;
    categoryLabel: string;
    categoryColor: string;
    duration: number;
    notes?: string;
    description?: string;
    diagramImage?: string | null;
    players?: number | null;
    intensity?: string;
    materials?: string | null;
  }>;
}

export function exportSessionPdf(header: PdfHeader, session: SessionPdfData) {
  const exercisesHtml = session.exercises
    .sort((a, b) => a.order - b.order)
    .map((ex, i) => `
      <div class="ex-card"${(ex.description?.length ?? 0) + (ex.notes?.length ?? 0) > 1800 ? ' style="page-break-inside:auto;break-inside:auto"' : ""}>
        <div class="ex-num-circle">${i + 1}</div>
        <div style="flex:1">
          <div class="ex-name">${escHtml(ex.name)}</div>
          <span class="ex-cat" style="color:${/^#[0-9a-fA-F]{6}$/.test(ex.categoryColor||"")?ex.categoryColor:"#555"};border-color:${/^#[0-9a-fA-F]{6}$/.test(ex.categoryColor||"")?ex.categoryColor:"#555"}">${escHtml(ex.categoryLabel)}</span>
          <div class="ex-meta">${ex.duration} min${ex.players ? ` · ${ex.players} giocatori` : ""}${ex.intensity ? ` · intensità ${escHtml(ex.intensity)}` : ""}${ex.materials ? ` · ${escHtml(ex.materials)}` : ""}</div>
          ${ex.description ? chunkedTextHtml(ex.description, "ex-desc", 80, 14) : ""}
          ${ex.notes ? chunkedTextHtml(ex.notes, "ex-notes", 80, 14, { prefix: "Nota seduta: " }) : ""}
        </div>
        ${ex.diagramImage ? `<img src="${safeImgSrc(ex.diagramImage)}" class="ex-diagram" alt="diagramma" />` : ""}
      </div>`).join("");

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Seduta di Allenamento</title><style>${BASE_CSS}${accentCss(header)}</style></head><body>
    ${headerHtml(header)}
    <div class="session-title">${escHtml(session.title)}</div>
    <div class="session-meta">
      <span>${escHtml(session.date)}</span>
      <span>${session.duration} min</span>
      <span>${session.exercises.length} esercizi</span>
    </div>
    ${session.notes ? chunkedTextHtml(session.notes, "notes-box", 102, 20, { style: "margin-bottom:12px" }) : ""}
    <div class="section-label">Programma</div>
    ${exercisesHtml}
    <div class="total-bar">Durata totale: <strong>${session.duration} min</strong></div>
  </body></html>`;

  _printHtml(html, `Seduta - ${session.title}`);
}


// ─── Comandi Partita (scheda calci piazzati, A4 stampabile) ──────────────────
export interface ComandiPdfData {
  opponent: string;
  date: string; // già formattata in italiano
  time?: string | null;
  venue?: string | null;
  competition?: string | null;
  formation?: string | null;
  coachName?: string;
  sections: Array<{
    title: string;
    rows: Array<{ label: string; players: string; note?: string }>;
  }>;
  matchNotes?: string | null;
}

// ─── Layout Comandi: budget verticale A4 ─────────────────────────────────────
// La scheda deve stare in UNA pagina senza mai tagliare le Note partita:
// stimiamo l'altezza di ogni blocco e scegliamo la densità più leggibile
// che lascia spazio riservato alle note (testo avvolto o righe a mano).
export interface ComandiLayout {
  tier: number;
  rowPadPx: number;
  fontPx: number;
  labelFontPx: number;
  sectionTitlePx: number;
  notesLinePx: number;
  notesLines: number; // righe del box note in PRIMA pagina
  notesBodyPx: number;
  textLines: number; // righe totali delle note (wrapping conservativo)
  notesAvailLines: number;
  notesOverflow: boolean; // true: il resto va in pagine di continuazione
  estHeightPx: number; // altezza stimata della sola prima pagina
}

const COMANDI_TIERS = [
  { rowPadPx: 5, fontPx: 14.5, labelFontPx: 13.5, sectionTitlePx: 14.5, notesLinePx: 27 },
  { rowPadPx: 3.5, fontPx: 13.5, labelFontPx: 12.5, sectionTitlePx: 13.5, notesLinePx: 25 },
  { rowPadPx: 2.5, fontPx: 12.5, labelFontPx: 11.5, sectionTitlePx: 12.5, notesLinePx: 23 },
  { rowPadPx: 2, fontPx: 11.5, labelFontPx: 10.5, sectionTitlePx: 11.5, notesLinePx: 21 },
];

// Altezza utile: FIT_H (1047px, definito sotto) meno margine di sicurezza.
const COMANDI_BUDGET_PX = 1000;

export function computeComandiLayout(data: ComandiPdfData): ComandiLayout {
  const notesText = (data.matchNotes ?? "").trim();
  // Caratteri/riga conservativi per densità (box ~695px utili): la stima
  // vecchia (95 fissi) a 14.5px sottostimava le righe e tagliava il fondo.
  const charsFor = (t: (typeof COMANDI_TIERS)[number]) => Math.floor(695 / (t.fontPx * 0.56));
  const textLinesFor = (t: (typeof COMANDI_TIERS)[number]) =>
    notesText ? wrapPdfNoteLines(notesText, charsFor(t)).length : 0;

  const estFor = (t: (typeof COMANDI_TIERS)[number]) => {
    const rowH = (r: ComandiPdfData["sections"][number]["rows"][number]) => {
      const labelLines = Math.max(1, Math.ceil((r.label || "").length / 20));
      const valLines = Math.max(1, Math.ceil((r.players || "").length / 24));
      const lines = Math.max(labelLines, valLines);
      // Nota di riga lunga: avvolge su più righe, va conteggiata tutta.
      const noteH = r.note ? Math.max(15, Math.ceil(r.note.length / 26) * 14 + 2) : 0;
      return lines * t.fontPx * 1.25 + 2 * t.rowPadPx + 1 + noteH;
    };
    const sectionH = (sec: ComandiPdfData["sections"][number]) =>
      t.sectionTitlePx * 1.25 + 12 + 24 + sec.rows.reduce((n, r) => n + rowH(r), 0) + 8;
    const leftH = data.sections.filter((_, i) => i % 2 === 0).reduce((n, s) => n + sectionH(s), 0);
    const rightH = data.sections.filter((_, i) => i % 2 === 1).reduce((n, s) => n + sectionH(s), 0);
    const titleRowH = 80; // logo 56px + filetto oro + margini
    const headGridH = 84; // due righe + eventuale sotto-riga competizione
    const notesTitleH = t.sectionTitlePx * 1.25 + 12;
    const footH = 22;
    const base = titleRowH + headGridH + Math.max(leftH, rightH) + notesTitleH + footH;
    const availLines = Math.floor((COMANDI_BUDGET_PX - base - 6) / t.notesLinePx);
    const textLines = textLinesFor(t);
    const overflow = !!notesText && textLines > availLines;
    const lines = !notesText
      ? Math.max(3, Math.min(6, availLines))
      : overflow
        ? Math.max(1, availLines)
        : Math.max(textLines, 3);
    const notesBodyPx = lines * t.notesLinePx + 6;
    return { lines, textLines, availLines, overflow, notesBodyPx, total: base + notesBodyPx };
  };

  const toLayout = (i: number, e: ReturnType<typeof estFor>): ComandiLayout => ({
    tier: i, ...COMANDI_TIERS[i], notesLines: e.lines, notesBodyPx: e.notesBodyPx,
    textLines: e.textLines, notesAvailLines: e.availLines, notesOverflow: e.overflow,
    estHeightPx: Math.round(e.total),
  });

  // Note vuote: puntiamo a 5–6 righe da scrivere a mano; se la densità
  // massima ne lascia solo 3, scendiamo di un gradino (testo appena più
  // piccolo, molte più righe utili in panchina).
  if (!notesText) {
    let best: ComandiLayout | null = null;
    for (let i = 0; i < COMANDI_TIERS.length; i++) {
      const cand = toLayout(i, estFor(COMANDI_TIERS[i]));
      if (cand.estHeightPx <= COMANDI_BUDGET_PX && cand.notesLines >= 5) return cand;
      if (!best || cand.notesLines > best.notesLines) best = cand;
    }
    if (best) return best;
  }

  // Prima scelta: una pagina sola, densità più leggibile che ci sta.
  for (let i = 0; i < COMANDI_TIERS.length; i++) {
    const e = estFor(COMANDI_TIERS[i]);
    if (!e.overflow && e.total <= COMANDI_BUDGET_PX) return toLayout(i, e);
  }
  // Note estreme: 2+ pagine leggibili invece di una tagliata. Densità più
  // leggibile che lascia almeno 3 righe note in prima pagina, resto a seguire.
  for (let i = 0; i < COMANDI_TIERS.length; i++) {
    const e = estFor(COMANDI_TIERS[i]);
    if (e.availLines >= 3) return toLayout(i, e);
  }
  const last = COMANDI_TIERS.length - 1;
  return toLayout(last, estFor(COMANDI_TIERS[last]));
}

export function buildComandiPdfHtml(header: PdfHeader, data: ComandiPdfData): string {
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const L = computeComandiLayout(data);

  const sectionHtml = (sec: ComandiPdfData["sections"][number], num: number) => `
    <div class="comandi-section">
      <div class="comandi-section-title">${num}. ${esc(sec.title)}</div>
      <table class="comandi-table">
        <thead><tr><th class="comandi-th-label">Comando / Ruolo</th><th>Giocatore</th></tr></thead>
        <tbody>
        ${sec.rows.map((r) => `
          <tr>
            <td class="comandi-label">${esc(r.label)}</td>
            <td class="comandi-val">${r.players ? esc(r.players) : '<span class="comandi-empty">—</span>'}${r.note ? `<div class="comandi-note">${esc(r.note)}</div>` : ""}</td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div>`;

  // Due colonne come la scheda cartacea di Giacomo: sezioni dispari a
  // sinistra (1, 3, 5…), pari a destra (2, 4, 6…), nell'ordine del mister.
  const leftHtml = data.sections.filter((_, i) => i % 2 === 0).map((sec, j) => sectionHtml(sec, j * 2 + 1)).join("");
  const rightHtml = data.sections.filter((_, i) => i % 2 === 1).map((sec, j) => sectionHtml(sec, j * 2 + 2)).join("");

  // Note Partita: SEMPRE presenti. Con testo del mister lo stampano;
  // vuote restano righe da compilare a mano in panchina. Testo estremo:
  // prima pagina fino a budget, resto in pagine di continuazione A4.
  const notesText = (data.matchNotes ?? "").trim();
  const noteLines = notesText
    ? wrapPdfNoteLinesDetailed(notesText, Math.floor(695 / (L.fontPx * 0.56)))
    : [];
  const noteChunks = L.notesOverflow
    ? paginatePdfNoteLines(noteLines, L.notesLines, Math.floor(880 / L.notesLinePx))
    : [noteLines];
  const notesHtml = `
    <div class="comandi-notes-section">
      <div class="comandi-section-title">${data.sections.length + 1}. Note partita</div>
      <div class="comandi-notes-body">${noteChunkHtml(noteChunks[0] ?? [], esc)}</div>
    </div>`;
  const notesContHtml = noteChunks.length > 1 ? continuationPagesHtml({
    kicker: "Comandi Partita",
    title: `vs ${data.opponent}`,
    sectionTitle: `${data.sections.length + 1}. Note partita (continua)`,
    chunksHtml: noteChunks.slice(1).map((c) => noteChunkHtml(c, esc)),
    chunkLineCounts: noteChunks.slice(1).map((c) => c.length),
    notesLinePx: L.notesLinePx,
    fontPx: L.fontPx,
    foot: "Comandi Partita",
  }) : "";

  const dateCell = `${esc(data.date)}${data.time ? ` · ${esc(data.time)}` : ""}${data.venue ? ` · Campo: ${esc(data.venue)}` : ""}`;
  const misterCell = `${data.coachName ? esc(data.coachName) : "—"}${data.formation ? ` · Modulo: ${esc(data.formation)}` : ""}`;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Comandi Partita vs ${esc(data.opponent)}</title><style>${BASE_CSS}${FIT_PAGE_CSS}${PDF_CONT_CSS}${accentCss(header)}
  /* Comandi Partita: scheda da panchina ispirata al file del mister —
     compatta, due colonne, caratteri grandi; identità CoachBoard discreta
     (filetto oro sotto il titolo, marchio nel piè di pagina), stampabile
     in bianco e nero senza perdere leggibilità. */
  body { color:#111; }
  .comandi-title-row { display:flex; align-items:center; gap:12px; margin-bottom:4px; }
  .comandi-logo-box { width:128px; height:56px; flex-shrink:0; display:flex; align-items:center; justify-content:flex-start; }
  .comandi-logo-box .logo-img { height:56px !important; width:auto !important; max-width:128px !important; object-fit:contain !important; border-radius:6px !important; }
  .comandi-logo-box .logo-placeholder { width:56px !important; height:56px !important; border-radius:28px !important; font-size:26px !important; background:#0E5A3C !important; color:#D4AF37 !important; }
  .comandi-title { flex:1; text-align:center; font-size:28px; font-weight:900; letter-spacing:1.5px; text-transform:uppercase; color:#111; }
  .comandi-title-spacer { width:128px; flex-shrink:0; }
  .comandi-gold-rule { border:none; border-top:3px solid #D4AF37; margin:2px 0 10px; }
  .comandi-head-grid { width:100%; border-collapse:collapse; border:1.5px solid #111; margin-bottom:10px; table-layout:fixed; }
  .comandi-head-grid td { border:1px solid #111; padding:5px 9px; font-size:13.5px; vertical-align:top; overflow-wrap:anywhere; }
  .comandi-head-grid .hg-label { font-weight:800; text-transform:uppercase; }
  .comandi-head-grid .hg-sub { font-size:11.5px; color:#444; margin-top:1px; }
  .comandi-cols { display:flex; gap:12px; align-items:flex-start; }
  .comandi-col { flex:1; min-width:0; }
  .comandi-section { margin-bottom:8px; page-break-inside:avoid; }
  .comandi-section-title { background:#e8e8e8; color:#111; border:1.5px solid #111; border-bottom:none; font-size:${L.sectionTitlePx}px; font-weight:900; text-transform:uppercase; letter-spacing:0.4px; padding:5px 8px; }
  .comandi-table { width:100%; border-collapse:collapse; border:1.5px solid #111; table-layout:fixed; }
  .comandi-table th { background:#f2f2f2; border:1px solid #111; font-size:10.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; text-align:left; padding:3px 8px; color:#111; }
  .comandi-table td { border:1px solid #111; padding:${L.rowPadPx}px 8px; font-size:${L.fontPx}px; line-height:1.25; vertical-align:top; overflow-wrap:anywhere; }
  .comandi-th-label { width:44%; }
  .comandi-label { font-weight:700; text-transform:uppercase; color:#111; width:44%; font-size:${L.labelFontPx}px !important; }
  .comandi-val { font-weight:800; color:#111; }
  .comandi-empty { color:#bbb; font-weight:500; }
  .comandi-note { font-size:11px; color:#555; font-style:italic; font-weight:500; margin-top:2px; }
  .comandi-notes-section { margin-top:2px; }
  .comandi-notes-body { border:1.5px solid #111; padding:2px 10px; font-size:${L.fontPx}px; line-height:${L.notesLinePx}px; color:#111; min-height:${L.notesBodyPx}px; overflow:visible; overflow-wrap:anywhere; background:repeating-linear-gradient(to bottom, transparent 0, transparent ${L.notesLinePx - 1}px, #c9c9c9 ${L.notesLinePx - 1}px, #c9c9c9 ${L.notesLinePx}px); }
  .comandi-foot { margin-top:6px; font-size:9.5px; color:#888; text-align:right; }
  .comandi-foot .brand { color:#0E5A3C; font-weight:800; }
  </style></head><body>
    <div id="fitwrap"${notesContHtml ? ' style="height:auto;overflow:visible"' : ""}><div id="fitpage">
    <div class="comandi-title-row">
      <div class="comandi-logo-box">${logoHtml(header.logoUrl, header.teamName)}</div>
      <div class="comandi-title">Comandi Partita</div>
      <div class="comandi-title-spacer"></div>
    </div>
    <hr class="comandi-gold-rule" />
    <table class="comandi-head-grid">
      <tr>
        <td><span class="hg-label">Squadra:</span> ${esc(header.teamName || "—")}</td>
        <td><span class="hg-label">Avversario:</span> ${esc(data.opponent)}</td>
      </tr>
      <tr>
        <td><span class="hg-label">Data:</span> ${dateCell}${data.competition ? `<div class="hg-sub">${esc(data.competition)}</div>` : ""}</td>
        <td><span class="hg-label">Mister:</span> ${misterCell}</td>
      </tr>
    </table>
    <div class="comandi-cols">
      <div class="comandi-col comandi-col-left">${leftHtml}</div>
      <div class="comandi-col comandi-col-right">${rightHtml}</div>
    </div>
    ${notesHtml}
    <div class="comandi-foot">Comandi Partita · <span class="brand">MisterProLab</span> CoachBoard</div>
    </div></div>
    ${notesContHtml}
    ${FIT_PAGE_SCRIPT}
  </body></html>`;

  return html;
}

export function exportComandiPdf(header: PdfHeader, data: ComandiPdfData) {
  _printHtml(buildComandiPdfHtml(header, data), `Comandi Partita vs ${data.opponent}`);
}

// ─── Convocazione ─────────────────────────────────────────────────────────────
export interface ConvocationPdfData {
  opponent: string;
  date: string;
  time?: string;
  venue?: string;
  homeAway: "home" | "away";
  competition?: string;
  // Niente numero di maglia in convocazione: i numeri si assegnano dopo e
  // compaiono solo in formazione, foglio partita e Comandi.
  players: Array<{
    name: string;
    firstName?: string | null;
    lastName?: string | null;
    nameOrder?: string | null;
    role: string;
  }>;
  notes?: string;
  meetingTime?: string;
  meetingPlace?: string;
}

export function buildConvocationPdfHtml(header: PdfHeader, data: ConvocationPdfData): string {
  const fmtDate = (d: string) => { const [y, m, day] = d.split("-"); return `${day}/${m}/${y}`; };

  // Convocati in ordine alfabetico per cognome (poi nome), senza numeri.
  const sortedPlayers = [...data.players].sort(comparePlayersBySurname);
  const playersHtml = sortedPlayers.map(p => `
    <div class="player-row">
      <div class="player-dot" style="background:${ROLE_COLORS[p.role] ?? "#888"}"></div>
      <span class="player-name">${escHtml(p.name)}</span>
    </div>`).join("");

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Convocazione</title><style>${BASE_CSS}${accentCss(header)}</style></head><body>
    ${headerHtml(header)}
    <div class="match-meta">
      ${data.competition ? `<span class="badge badge-comp">${escHtml(data.competition.toUpperCase())}</span>` : ""}
      <span class="vs-title">vs <span class="vs-opp">${escHtml(data.opponent)}</span></span>
      <span class="meta-detail">${fmtDate(data.date)}${data.time ? `  ⚽ ${escHtml(data.time)}` : ""}</span>
      ${data.venue ? `<span class="meta-detail">📍 ${escHtml(data.venue)}</span>` : ""}
      <span class="badge ${data.homeAway === "home" ? "badge-home" : "badge-away"}">${data.homeAway === "home" ? "CASA" : "TRASFERTA"}</span>
    </div>
    ${(data.meetingTime || data.meetingPlace) ? `
    <div style="background:#f0f7f3;border:1px solid #0E5A3C30;border-radius:8px;padding:10px 14px;margin-bottom:12px;display:flex;gap:24px;align-items:center">
      ${data.meetingTime ? `<div><span style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase">Ora ritrovo</span><div style="font-size:16px;font-weight:800;color:#0E5A3C">🕐 ${escHtml(data.meetingTime)}</div></div>` : ""}
      ${data.meetingPlace ? `<div><span style="font-size:10px;font-weight:700;color:#888;text-transform:uppercase">Luogo ritrovo</span><div style="font-size:16px;font-weight:800;color:#0E5A3C">📍 ${escHtml(data.meetingPlace)}</div></div>` : ""}
    </div>` : ""}
    <div class="section-label">Convocati (${data.players.length})</div>
    <div class="players-grid" style="grid-auto-flow:column;grid-template-rows:repeat(${Math.max(1, Math.ceil(sortedPlayers.length / 2))},auto)">${playersHtml}</div>
    ${data.notes ? `<div class="notes-label">Note</div>${chunkedTextHtml(data.notes, "notes-box", 102, 20)}` : ""}
  </body></html>`;

  return html;
}

export function exportConvocationPdf(header: PdfHeader, data: ConvocationPdfData) {
  _printHtml(buildConvocationPdfHtml(header, data), `Convocazione vs ${data.opponent}`);
}

// ─── Fit-to-one-page (A4) ─────────────────────────────────────────────────────
// Area utile A4 con margine 10mm @96dpi: 190mm x 277mm ≈ 718px x 1047px.
const FIT_W = 718;
const FIT_H = 1047;

const FIT_PAGE_CSS = `
  @page { size: A4 portrait; margin: 10mm; }
  body { padding: 0; }
  #fitwrap { width: ${FIT_W}px; height: ${FIT_H}px; overflow: hidden; }
  #fitpage { width: ${FIT_W}px; transform-origin: top left; }
  #fitpage .logo-placeholder, #fitpage .logo-img { width: 74px; height: 74px; border-radius: 10px; }
  #fitpage .logo-placeholder { border-radius: 37px; font-size: 34px; }
  #fitpage .pdf-header { margin-bottom: 8px; }
  #fitpage .header-divider { margin-bottom: 10px; }
  @media print { body { padding: 0; } .close-bar { display: none; } }
`;

// Riduce progressivamente la scala (allargando in proporzione il contenuto, così da
// sfruttare tutta la larghezza del foglio) finché l'altezza sta in una singola pagina A4.
const FIT_PAGE_SCRIPT = `<script>
  (function () {
    var MAX_W = ${FIT_W}, MAX_H = ${FIT_H}, MIN_S = 0.3;
    function fit() {
      var el = document.getElementById('fitpage');
      if (!el) return;
      el.style.transform = 'none';
      el.style.width = MAX_W + 'px';
      if (el.scrollHeight <= MAX_H) return;
      for (var s = 0.99; s >= MIN_S; s -= 0.01) {
        el.style.width = Math.floor(MAX_W / s) + 'px';
        el.style.transform = 'scale(' + s + ')';
        if (el.scrollHeight * s <= MAX_H) return;
      }
      // Contenuto estremo (es. note lunghissime): mai tagliare nel fitwrap.
      // Torna a dimensione piena e lascia fluire su più pagine A4.
      el.style.transform = 'none';
      el.style.width = MAX_W + 'px';
      var wrap = document.getElementById('fitwrap');
      if (wrap) { wrap.style.height = 'auto'; wrap.style.overflow = 'visible'; }
    }
    fit();
    window.addEventListener('load', fit);
    setTimeout(fit, 250);
  })();
<\/script>`;

// ─── Rosa ─────────────────────────────────────────────────────────────────────
export interface RosterPdfData {
  /** Giocatori già ordinati (per cognome) e raggruppati per ruolo dal chiamante */
  groups: Array<{
    role: string;          // portiere | difensore | centrocampista | attaccante
    roleLabel: string;
    players: Array<{
      name: string;
      number?: number | null;
      roleLabel: string;         // ruolo/sottoruolo principale
      secondaryLabel?: string | null;
      dateOfBirth?: string | null;
      foot?: string | null;      // già tradotto
      notes?: string | null;
    }>;
  }>;
  total: number;
}

export function exportRosterPdf(header: PdfHeader, data: RosterPdfData) {
  const birthYear = (d?: string | null) => {
    const y = String(d ?? "").trim().slice(0, 4);
    return /^\d{4}$/.test(y) ? y : "—";
  };

  const groups = data.groups.filter(g => g.players.length > 0);
  const allPlayers = groups.flatMap(g => g.players);
  // Colonne opzionali: mostrate solo se almeno un giocatore le usa (meno vuoti = più ordine)
  const showSecondary = allPlayers.some(p => !!p.secondaryLabel);
  const showNotes = allPlayers.some(p => !!p.notes);
  const colCount = 5 + (showSecondary ? 1 : 0) + (showNotes ? 1 : 0);

  const body = groups.map(g => {
    const color = ROLE_COLORS[g.role] ?? "#888";
    const groupRow = `
      <tr class="rt-group-row">
        <td colspan="${colCount}" style="border-left:3px solid ${color}">
          <span class="rt-group-name">${escHtml(g.roleLabel)}</span>
          <span class="rt-group-count">${g.players.length}</span>
        </td>
      </tr>`;
    const rows = g.players.map(p => `
      <tr>
        <td class="rt-num">${p.number != null ? escHtml(p.number) : "–"}</td>
        <td class="rt-name">${escHtml(p.name)}</td>
        <td class="rt-c"><span class="rt-tag" style="color:${color};border-color:${color}55;background:${color}12">${escHtml(p.roleLabel || "–")}</span></td>
        ${showSecondary ? `<td class="rt-c">${p.secondaryLabel ? `<span class="rt-tag rt-tag-sec">${escHtml(p.secondaryLabel)}</span>` : `<span class="rt-dim">–</span>`}</td>` : ""}
        <td class="rt-c">${birthYear(p.dateOfBirth)}</td>
        <td class="rt-c">${escHtml(p.foot) || `<span class="rt-dim">–</span>`}</td>
        ${showNotes ? `<td class="rt-notes">${escHtml(p.notes || "")}</td>` : ""}
      </tr>`).join("");
    return groupRow + rows;
  }).join("");

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Rosa</title><style>${BASE_CSS}${FIT_PAGE_CSS}${accentCss(header)}</style></head><body>
    <div id="fitwrap"><div id="fitpage">
    ${headerHtml(header)}
    ${groups.length === 0 ? `<div class="notes-box">Nessun giocatore in rosa</div>` : `
    <table class="roster-table">
      <thead>
        <tr>
          <th class="rt-c" style="width:34px">N°</th>
          <th style="width:${showNotes ? "26%" : "34%"}">Giocatore</th>
          <th class="rt-c" style="width:14%">Ruolo</th>
          ${showSecondary ? `<th class="rt-c" style="width:14%">2° ruolo</th>` : ""}
          <th class="rt-c" style="width:9%">Anno</th>
          <th class="rt-c" style="width:12%">Piede</th>
          ${showNotes ? `<th>Note</th>` : ""}
        </tr>
      </thead>
      <tbody>${body}</tbody>
    </table>
    <div class="rt-footer">Totale rosa: <strong>${data.total}</strong> giocatori</div>`}
    </div></div>
    ${FIT_PAGE_SCRIPT}
  </body></html>`;

  _printHtml(html, `Rosa ${header.teamName || "MisterProLab"}`);
}

// ─── Schemi Campo Tattico: PDF singolo + Libro schemi ─────────────────────────
// Ogni schema diventa una pagina A4 stampabile: diagramma grande e fedele
// (pedine, frecce, linee, pallone, testi sul campo), note del mister e righe
// per annotare a mano. Il "Libro schemi" raccoglie più schemi in un unico PDF
// con copertina e indice: il quaderno tattico personale del mister.
export type SchemeFieldType = "full" | "half" | "threequarter";

export interface SchemePdfData {
  name: string;
  formation?: string | null;
  fieldType: SchemeFieldType;
  category?: string | null;
  notes?: string | null;
  players: Array<{ x: number; y: number; label: string; color: string; team: string }>;
  lines: Array<{ x1: number; y1: number; x2: number; y2: number; type: "arrow" | "line" }>;
  fieldTexts?: Array<{ x: number; y: number; text: string }>;
  fieldW: number;
  fieldH: number;
}

const SCHEME_RATIO: Record<SchemeFieldType, number> = { full: 1.55, half: 0.85, threequarter: 1.18 };
const SCHEME_FIELD_LABEL: Record<SchemeFieldType, string> = {
  full: "Campo intero", half: "Metà campo", threequarter: "¾ campo",
};

/**
 * Diagramma SVG dello schema, fedele al Campo Tattico: stesse segnature per
 * tipo di campo, pedine colorate con etichetta, frecce rosse piene, linee
 * gialle tratteggiate, pallone e testi liberi. Coordinate normalizzate da
 * fieldW/fieldH, quindi identico a qualsiasi dimensione di stampa.
 */
export function buildSchemePitchSvg(scheme: SchemePdfData, W = 640): string {
  const ratio = SCHEME_RATIO[scheme.fieldType] ?? 1.55;
  const H = Math.round(W * ratio);
  const pad = W * 0.035;
  const fw = scheme.fieldW > 0 ? scheme.fieldW : 343;
  const fh = scheme.fieldH > 0 ? scheme.fieldH : fw * ratio;
  const X = (x: number) => Math.max(0, Math.min(W, (x / fw) * W));
  const Y = (y: number) => Math.max(0, Math.min(H, (y / fh) * H));
  const lc = "rgba(255,255,255,0.65)";
  const sw = Math.max(1.6, W * 0.004);

  const stripeCount = scheme.fieldType === "full" ? 10 : scheme.fieldType === "half" ? 6 : 8;
  const stripes = Array.from({ length: stripeCount }, (_, i) =>
    `<rect x="0" y="${(i * H / stripeCount).toFixed(1)}" width="${W}" height="${(H / stripeCount / 2).toFixed(1)}" fill="#1e5428" opacity="0.45"/>`
  ).join("");

  const goal = (top: boolean) =>
    `<rect x="${W * 0.38}" y="${top ? 2 : H - pad - 2}" width="${W * 0.24}" height="${pad}" fill="none" stroke="rgba(255,255,255,0.9)" stroke-width="${sw * 1.3}"/>`;
  const cornerArcs = `
    <path d="M ${pad} ${pad + W * 0.05} A ${W * 0.05} ${W * 0.05} 0 0 1 ${pad + W * 0.05} ${pad}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
    <path d="M ${W - pad - W * 0.05} ${pad} A ${W * 0.05} ${W * 0.05} 0 0 1 ${W - pad} ${pad + W * 0.05}" fill="none" stroke="${lc}" stroke-width="${sw}"/>`;

  let markings = "";
  if (scheme.fieldType === "full") {
    markings = `
      <rect x="${pad}" y="${pad}" width="${W - pad * 2}" height="${H - pad * 2}" fill="none" stroke="${lc}" stroke-width="${sw * 1.3}"/>
      <line x1="${pad}" y1="${H / 2}" x2="${W - pad}" y2="${H / 2}" stroke="${lc}" stroke-width="${sw}"/>
      <circle cx="${W / 2}" cy="${H / 2}" r="${W * 0.155}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      <circle cx="${W / 2}" cy="${H / 2}" r="${W * 0.011}" fill="${lc}"/>
      <rect x="${W * 0.21}" y="${pad}" width="${W * 0.58}" height="${H * 0.16}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      <rect x="${W * 0.21}" y="${H - H * 0.16 - pad}" width="${W * 0.58}" height="${H * 0.16}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      <rect x="${W * 0.34}" y="${pad}" width="${W * 0.32}" height="${H * 0.07}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      <rect x="${W * 0.34}" y="${H - H * 0.07 - pad}" width="${W * 0.32}" height="${H * 0.07}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      ${goal(true)}${goal(false)}
      <circle cx="${W / 2}" cy="${H * 0.115 + pad}" r="${W * 0.009}" fill="${lc}"/>
      <circle cx="${W / 2}" cy="${H - H * 0.115 - pad}" r="${W * 0.009}" fill="${lc}"/>`;
  } else if (scheme.fieldType === "half") {
    markings = `
      <rect x="${pad}" y="${pad}" width="${W - pad * 2}" height="${H - pad * 2}" fill="none" stroke="${lc}" stroke-width="${sw * 1.3}"/>
      ${goal(true)}
      <rect x="${W * 0.34}" y="${pad}" width="${W * 0.32}" height="${H * 0.14}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      <rect x="${W * 0.21}" y="${pad}" width="${W * 0.58}" height="${H * 0.33}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      <circle cx="${W / 2}" cy="${pad + H * 0.22}" r="${W * 0.009}" fill="${lc}"/>
      <line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="rgba(255,255,255,0.85)" stroke-width="${sw * 1.6}"/>
      <circle cx="${W / 2}" cy="${H - pad}" r="${W * 0.011}" fill="${lc}"/>
      ${cornerArcs}`;
  } else {
    const midY = H * 0.70;
    markings = `
      <rect x="${pad}" y="${pad}" width="${W - pad * 2}" height="${H - pad * 2}" fill="none" stroke="${lc}" stroke-width="${sw * 1.3}"/>
      ${goal(true)}
      <rect x="${W * 0.34}" y="${pad}" width="${W * 0.32}" height="${H * 0.11}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      <rect x="${W * 0.21}" y="${pad}" width="${W * 0.58}" height="${H * 0.24}" fill="none" stroke="${lc}" stroke-width="${sw}"/>
      <circle cx="${W / 2}" cy="${pad + H * 0.16}" r="${W * 0.009}" fill="${lc}"/>
      <line x1="${pad}" y1="${midY}" x2="${W - pad}" y2="${midY}" stroke="${lc}" stroke-width="${sw}" stroke-dasharray="${W * 0.023},${W * 0.015}"/>
      <circle cx="${W / 2}" cy="${midY}" r="${W * 0.011}" fill="${lc}"/>
      ${cornerArcs}`;
  }

  const lineTokens = (scheme.lines ?? []).map((l) => {
    const x1 = X(l.x1), y1 = Y(l.y1), x2 = X(l.x2), y2 = Y(l.y2);
    const color = l.type === "arrow" ? "#ff6b6b" : "#f1c40f";
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const L = W * 0.038, spread = 0.42;
    const ax = x2 - L * Math.cos(angle - spread), ay = y2 - L * Math.sin(angle - spread);
    const bx = x2 - L * Math.cos(angle + spread), by = y2 - L * Math.sin(angle + spread);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${(W * 0.008).toFixed(1)}" stroke-linecap="round" ${l.type === "line" ? `stroke-dasharray="${(W * 0.02).toFixed(1)},${(W * 0.014).toFixed(1)}"` : ""} opacity="0.95"/>
      ${l.type === "arrow" ? `<polygon points="${x2.toFixed(1)},${y2.toFixed(1)} ${ax.toFixed(1)},${ay.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}" fill="${color}" opacity="0.95"/>` : ""}`;
  }).join("");

  const tokenR = W * 0.041;
  const playerTokens = (scheme.players ?? []).map((p) => {
    const px = X(p.x), py = Y(p.y);
    const isBall = p.team === "ball";
    if (isBall) {
      return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${tokenR.toFixed(1)}" fill="#ffffff" stroke="rgba(0,0,0,0.35)" stroke-width="${(W * 0.003).toFixed(1)}"/>
        <text x="${px.toFixed(1)}" y="${(py + tokenR * 0.42).toFixed(1)}" text-anchor="middle" font-size="${(tokenR * 1.15).toFixed(1)}">⚽</text>`;
    }
    const label = (p.label ?? "").trim();
    const fs = label.length <= 2 ? tokenR * 0.92 : label.length === 3 ? tokenR * 0.78 : label.length === 4 ? tokenR * 0.64 : tokenR * 0.52;
    const fill = /^#[0-9a-fA-F]{3,8}$/.test(p.color ?? "") ? p.color : "#888888";
    return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${tokenR.toFixed(1)}" fill="${fill}" stroke="rgba(255,255,255,0.85)" stroke-width="${(W * 0.0045).toFixed(1)}"/>
      ${label ? `<text x="${px.toFixed(1)}" y="${(py + fs * 0.36).toFixed(1)}" text-anchor="middle" font-size="${fs.toFixed(1)}" font-weight="900" fill="#ffffff">${escHtml(label)}</text>` : ""}`;
  }).join("");

  const textTokens = (scheme.fieldTexts ?? []).map((ft) => {
    const px = X(ft.x), py = Y(ft.y);
    const fs = W * 0.032;
    const w = Math.min(W - px - 4, ft.text.length * fs * 0.62 + fs * 0.9);
    return `<rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${w.toFixed(1)}" height="${(fs * 1.55).toFixed(1)}" rx="${(fs * 0.35).toFixed(1)}" fill="rgba(0,0,0,0.62)"/>
      <text x="${(px + fs * 0.45).toFixed(1)}" y="${(py + fs * 1.12).toFixed(1)}" font-size="${fs.toFixed(1)}" font-weight="700" fill="#ffffff">${escHtml(ft.text)}</text>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="border-radius:12px;overflow:hidden;display:block">
    <rect x="0" y="0" width="${W}" height="${H}" fill="#1a4a22"/>
    ${stripes}${markings}${lineTokens}${playerTokens}${textTokens}
  </svg>`;
}

// Pagina A4: area utile 718x1047px (margine 10mm @96dpi, come il fit-page).
const SCHEME_PAGE_CSS = `
  @page { size: A4 portrait; margin: 10mm; }
  body { padding: 0; color: #111; }
  .scheme-page { width: 718px; min-height: 1040px; padding: 30px 36px 44px; position: relative; overflow: visible; background: #fff; }
  .scheme-page:not(:last-child) { page-break-after: always; break-after: page; }
  .scheme-head { display: flex; align-items: center; justify-content: space-between; }
  .scheme-head-left { display: flex; align-items: center; gap: 14px; }
  .scheme-logo-box { width: auto; max-width: 140px; height: 56px; flex-shrink: 0; display: flex; align-items: center; justify-content: flex-start; }
  .scheme-logo-box .logo-img { height: 56px !important; width: auto !important; max-width: 140px !important; object-fit: contain !important; border-radius: 6px !important; }
  .scheme-logo-box .logo-placeholder { width: 56px !important; height: 56px !important; border-radius: 28px !important; font-size: 26px !important; background: #0E5A3C !important; color: #D4AF37 !important; }
  .scheme-team { font-size: 22px; font-weight: 900; color: #0E5A3C; }
  .scheme-kicker { font-size: 11px; font-weight: 800; letter-spacing: 1.6px; text-transform: uppercase; color: #888; margin-top: 2px; }
  .scheme-gold-rule { border: none; border-top: 3px solid #D4AF37; margin: 10px 0 14px; }
  .scheme-title { font-size: 30px; font-weight: 900; line-height: 1.15; color: #111; }
  .scheme-meta { display: flex; flex-wrap: wrap; gap: 7px; margin: 10px 0 14px; align-items: center; }
  .scheme-badge { border-radius: 6px; padding: 3px 11px; font-size: 12px; font-weight: 800; display: inline-block; background: #f0f0f0; color: #333; border: 1px solid #d9d9d9; }
  .scheme-badge-form { background: #0E5A3C15; color: #0E5A3C; border-color: #0E5A3C40; }
  .scheme-pitch { display: flex; justify-content: center; }
  .scheme-legend { display: flex; justify-content: center; gap: 22px; margin-top: 10px; font-size: 11.5px; color: #555; font-weight: 600; }
  .scheme-legend .lg-arrow { color: #e05252; font-weight: 900; }
  .scheme-legend .lg-line { color: #b7950b; font-weight: 900; }
  .scheme-notes-title { background: #e8e8e8; color: #111; border: 1.5px solid #111; border-bottom: none; font-size: 13.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; padding: 5px 9px; margin-top: 14px; }
  .scheme-notes-body { border: 1.5px solid #111; padding: 2px 10px; font-size: 14.5px; line-height: 27px; color: #111; overflow: visible; overflow-wrap: anywhere; background: repeating-linear-gradient(to bottom, transparent 0, transparent 26px, #c9c9c9 26px, #c9c9c9 27px); }
  .scheme-foot { position: absolute; left: 36px; right: 36px; bottom: 16px; display: flex; justify-content: space-between; font-size: 10px; color: #888; }
  .scheme-foot .brand { color: #0E5A3C; font-weight: 800; }
  /* Copertina Libro schemi: minimal e neutra (bianco, stampabile).
     Il colore squadra compare solo come filetto sottile (accentCss),
     mai come fondo: non tutti i mister gradiscono il verde. */
  .book-cover { background: #fff; color: #111; padding: 60px 56px 52px; border-top: 6px solid #111; }
  .book-cover .cover-top { display: flex; justify-content: space-between; align-items: flex-start; }
  .book-cover .cover-logo-box { width: 200px; height: 96px; display: flex; align-items: center; justify-content: flex-start; }
  .book-cover .cover-logo-box .logo-img { height: 96px !important; width: auto !important; max-width: 200px !important; object-fit: contain !important; }
  .book-cover .cover-logo-box .logo-placeholder { width: 84px !important; height: 84px !important; border-radius: 42px !important; font-size: 40px !important; background: #f0f0f0 !important; color: #555 !important; border: 1.5px solid #d9d9d9; }
  .book-cover .cover-brand { font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: #999; text-align: right; line-height: 1.7; }
  .book-cover .cover-team { margin-top: 150px; font-size: 15px; font-weight: 800; letter-spacing: 2.5px; text-transform: uppercase; color: #777; }
  .book-cover .cover-title { margin-top: 10px; font-size: 68px; font-weight: 900; line-height: 1.04; letter-spacing: 0.5px; text-transform: uppercase; color: #111; }
  .book-cover .cover-rule { border: none; border-top: 4px solid #111; width: 72px; margin: 32px 0; }
  .book-cover .cover-sub { font-size: 17px; line-height: 1.55; color: #555; max-width: 470px; }
  .book-cover .cover-coach { margin-top: 26px; font-size: 16px; font-weight: 700; color: #111; }
  .book-cover .cover-meta { position: absolute; left: 56px; right: 56px; bottom: 52px; display: flex; justify-content: space-between; border-top: 1px solid #e2e2e2; padding-top: 16px; font-size: 14px; font-weight: 600; color: #777; }
  /* Indice */
  .book-index-title { font-size: 34px; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; color: #111; }
  .book-index-row { display: flex; align-items: baseline; gap: 12px; padding: 9px 2px; border-bottom: 1px solid #e2e2e2; }
  .book-index-num { width: 34px; flex-shrink: 0; font-size: 15px; font-weight: 900; color: #0E5A3C; }
  .book-index-name { flex: 1; font-size: 16.5px; font-weight: 700; color: #111; }
  .book-index-meta { font-size: 12.5px; color: #777; font-weight: 600; }
  .book-index-page { width: 44px; flex-shrink: 0; text-align: right; font-size: 15px; font-weight: 800; color: #111; }
  @media print { body { padding: 0; } .close-bar { display: none; } }
`;

// Note schema: in prima pagina stanno al massimo 10 righe (il diagramma si
// riduce di conseguenza); oltre, pagine di continuazione da 28 righe.
// Prima il cap a 10 righe + overflow:hidden tagliava tutto il resto.
export interface SchemeNotesLayout {
  wrappedLines: number;
  firstPageBoxLines: number; // righe del box in prima pagina (min 4, vuote 5)
  continuationPages: number;
  pitchW: number;
  notesBodyPx: number;
}
const SCHEME_NOTES_FIRST_MAX = 10;
const SCHEME_NOTES_CONT_LINES = 28;
export function computeSchemeNotesLayout(scheme: SchemePdfData): SchemeNotesLayout {
  const notesText = (scheme.notes ?? "").trim();
  const ratio = SCHEME_RATIO[scheme.fieldType] ?? 1.55;
  const wrappedLines = notesText
    ? wrapPdfNoteLines(notesText, Math.floor(623 / (14.5 * 0.56))).length // 76 car/riga
    : 0;
  const firstPageBoxLines = notesText
    ? Math.min(SCHEME_NOTES_FIRST_MAX, Math.max(4, wrappedLines))
    : 5;
  const notesBodyPx = firstPageBoxLines * 27 + 6;
  const pitchMaxH = 1040 - 30 - 44 - 86 - 104 - 30 - 14 - (32 + notesBodyPx);
  // Niente pavimento a 300px: con 9-10 righe note il campo si riduce un po'
  // ma resta intero in pagina invece di spingere le note fuori (taglio).
  const pitchW = Math.max(240, Math.min(646, Math.floor(pitchMaxH / ratio)));
  const continuationPages = Math.ceil(
    Math.max(0, wrappedLines - SCHEME_NOTES_FIRST_MAX) / SCHEME_NOTES_CONT_LINES
  );
  return { wrappedLines, firstPageBoxLines, continuationPages, pitchW, notesBodyPx };
}
export function countSchemePdfPages(scheme: SchemePdfData): number {
  return 1 + computeSchemeNotesLayout(scheme).continuationPages;
}

function schemePageHtml(
  header: PdfHeader,
  scheme: SchemePdfData,
  opts: { kicker: string; pageLabel?: string; contPageLabels?: string[] }
): string {
  const notesText = (scheme.notes ?? "").trim();
  const layout = computeSchemeNotesLayout(scheme);
  const noteLines = notesText
    ? wrapPdfNoteLinesDetailed(notesText, Math.floor(623 / (14.5 * 0.56)))
    : [];
  const noteChunks = paginatePdfNoteLines(noteLines, SCHEME_NOTES_FIRST_MAX, SCHEME_NOTES_CONT_LINES);
  const badges = [
    scheme.formation && scheme.formation !== "—" ? `<span class="scheme-badge scheme-badge-form">${escHtml(scheme.formation)}</span>` : "",
    `<span class="scheme-badge">${SCHEME_FIELD_LABEL[scheme.fieldType] ?? "Campo"}</span>`,
    scheme.category ? `<span class="scheme-badge">${escHtml(scheme.category)}</span>` : "",
  ].join("");
  const head = `
    <div class="scheme-head">
      <div class="scheme-head-left">
        <div class="scheme-logo-box">${logoHtml(header.logoUrl, header.teamName)}</div>
        <div>
          <div class="scheme-team">${escHtml(header.teamName || "MisterProLab")}</div>
          <div class="scheme-kicker">${escHtml(opts.kicker)}</div>
        </div>
      </div>
      <div class="header-brand">
        <img src="/icon-192.png" class="brand-logo" alt="MisterProLab" onerror="this.style.display='none'" />
      </div>
    </div>
    <hr class="scheme-gold-rule" />`;
  const foot = (label?: string) =>
    `<div class="scheme-foot"><span>${escHtml(opts.kicker)} · <span class="brand">MisterProLab</span> CoachBoard</span><span>${escHtml(label ?? "")}</span></div>`;

  const firstPage = `
  <div class="scheme-page">
    ${head}
    <div class="scheme-title">${escHtml(scheme.name || "Schema tattico")}</div>
    <div class="scheme-meta">${badges}</div>
    <div class="scheme-pitch">${buildSchemePitchSvg(scheme, layout.pitchW)}</div>
    <div class="scheme-legend">
      <span><span class="lg-arrow">━━▶</span> Freccia</span>
      <span><span class="lg-line">┅┅┅</span> Linea</span>
      <span>⚽ Pallone</span>
    </div>
    <div class="scheme-notes-title">Note</div>
    <div class="scheme-notes-body" style="min-height:${layout.notesBodyPx}px">${noteChunkHtml(noteChunks[0] ?? [], escHtml)}</div>
    ${foot(opts.pageLabel)}
  </div>`;

  // Continuazioni: stessa pagina A4, solo note (box rigato a tutta pagina).
  const contPages = noteChunks.slice(1).map((chunk, i) => `
  <div class="scheme-page">
    ${head}
    <div class="scheme-title">${escHtml(scheme.name || "Schema tattico")} — Note (continua)</div>
    <div class="scheme-notes-title">Note (continua)${noteChunks.length > 2 ? ` ${i + 1}/${noteChunks.length - 1}` : ""}</div>
    <div class="scheme-notes-body" style="min-height:${SCHEME_NOTES_CONT_LINES * 27 + 6}px">${noteChunkHtml(chunk, escHtml)}</div>
    ${foot(opts.contPageLabels?.[i])}
  </div>`).join("");

  return firstPage + contPages;
}

export function buildSchemePdfHtml(header: PdfHeader, scheme: SchemePdfData): string {
  const totalPages = countSchemePdfPages(scheme);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escHtml(scheme.name || "Schema tattico")}</title><style>${BASE_CSS}${SCHEME_PAGE_CSS}${accentCss(header)}</style></head><body data-pdf-pages="${totalPages}">
    ${schemePageHtml(header, scheme, {
      kicker: "Campo Tattico",
      pageLabel: totalPages > 1 ? `Pagina 1 di ${totalPages}` : undefined,
      contPageLabels: Array.from({ length: totalPages - 1 }, (_, i) => `Pagina ${i + 2} di ${totalPages}`),
    })}
  </body></html>`;
}

export function exportSchemePdf(header: PdfHeader, scheme: SchemePdfData) {
  _printHtml(buildSchemePdfHtml(header, scheme), scheme.name || "Schema tattico");
}

export interface SchemiBookOptions {
  dateLabel: string;      // già formattata in italiano, es. "13 dicembre 2026"
  coachName?: string;
}

const INDEX_ROWS_PER_PAGE = 20;

export function buildSchemiBookPdfHtml(header: PdfHeader, schemes: SchemePdfData[], opts: SchemiBookOptions): string {
  const indexPages = Math.max(1, Math.ceil(schemes.length / INDEX_ROWS_PER_PAGE));
  const firstSchemePage = 1 + indexPages + 1; // copertina + indice/i + primo schema
  // Ogni schema occupa 1 pagina + eventuali continuazioni delle note lunghe:
  // indice e numeri di pagina devono tenerne conto.
  const schemePageCounts = schemes.map((sc) => countSchemePdfPages(sc));
  const schemeStartPages: number[] = [];
  schemePageCounts.forEach((_, i) => {
    schemeStartPages.push(i === 0 ? firstSchemePage : schemeStartPages[i - 1] + schemePageCounts[i - 1]);
  });
  const totalPages = schemes.length === 0
    ? firstSchemePage - 1
    : schemeStartPages[schemes.length - 1] + schemePageCounts[schemes.length - 1] - 1;

  const cover = `
  <div class="scheme-page book-cover">
    <div class="cover-top">
      <div class="cover-logo-box">${logoHtml(header.logoUrl, header.teamName)}</div>
      <div class="cover-brand">MisterProLab<br/>CoachBoard</div>
    </div>
    <div class="cover-team">${escHtml(header.teamName || "MisterProLab")}</div>
    <div class="cover-title">Libro<br/>schemi</div>
    <hr class="cover-rule" />
    <div class="cover-sub">Le situazioni del Campo Tattico raccolte in un unico quaderno: uno schema per pagina, con le note del mister.</div>
    ${opts.coachName ? `<div class="cover-coach">Mister ${escHtml(opts.coachName)}</div>` : ""}
    <div class="cover-meta">
      <span>${schemes.length} ${schemes.length === 1 ? "schema" : "schemi"}</span>
      <span>${escHtml(opts.dateLabel)}</span>
    </div>
  </div>`;

  const indexHtml = Array.from({ length: indexPages }, (_, pi) => {
    const rows = schemes
      .slice(pi * INDEX_ROWS_PER_PAGE, (pi + 1) * INDEX_ROWS_PER_PAGE)
      .map((sc, j) => {
        const i = pi * INDEX_ROWS_PER_PAGE + j;
        const meta = [sc.formation && sc.formation !== "—" ? sc.formation : "", sc.category ?? ""].filter(Boolean).join(" · ");
        return `<div class="book-index-row">
          <span class="book-index-num">${i + 1}</span>
          <span class="book-index-name">${escHtml(sc.name || "Schema tattico")}</span>
          <span class="book-index-meta">${escHtml(meta)}</span>
          <span class="book-index-page">${schemeStartPages[i]}</span>
        </div>`;
      }).join("");
    return `
    <div class="scheme-page">
      <div class="scheme-head">
        <div class="scheme-head-left">
          <div class="scheme-logo-box">${logoHtml(header.logoUrl, header.teamName)}</div>
          <div>
            <div class="scheme-team">${escHtml(header.teamName || "MisterProLab")}</div>
            <div class="scheme-kicker">Libro schemi</div>
          </div>
        </div>
      </div>
      <hr class="scheme-gold-rule" />
      <div class="book-index-title">Indice</div>
      <div style="margin-top:16px">${rows}</div>
      <div class="scheme-foot"><span>Libro schemi · <span class="brand">MisterProLab</span> CoachBoard</span><span>Pagina ${2 + pi} di ${totalPages}</span></div>
    </div>`;
  }).join("");

  const schemePages = schemes.map((sc, i) =>
    schemePageHtml(header, sc, {
      kicker: "Libro schemi",
      pageLabel: `Pagina ${schemeStartPages[i]} di ${totalPages}`,
      contPageLabels: Array.from(
        { length: schemePageCounts[i] - 1 },
        (_, j) => `Pagina ${schemeStartPages[i] + j + 1} di ${totalPages}`
      ),
    })
  ).join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Libro schemi ${escHtml(header.teamName || "")}</title><style>${BASE_CSS}${SCHEME_PAGE_CSS}${accentCss(header)}</style></head><body data-pdf-pages="${totalPages}">
    ${cover}${indexHtml}${schemePages}
  </body></html>`;
}

export function exportSchemiBookPdf(header: PdfHeader, schemes: SchemePdfData[], opts: SchemiBookOptions) {
  _printHtml(buildSchemiBookPdfHtml(header, schemes, opts), `Libro schemi ${header.teamName || "MisterProLab"}`);
}

// ─── Campo tattico (legacy: SVG già pronto dal chiamante) ─────────────────────
export interface TacticalPdfData {
  boardName?: string;
  svgContent: string; // SVG string del campo
}

export function exportTacticalPdf(header: PdfHeader, data: TacticalPdfData) {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Campo Tattico</title><style>${BASE_CSS}${accentCss(header)}</style></head><body>
    ${headerHtml({ ...header, title: data.boardName || "Campo Tattico" })}
    <div class="pitch-wrap">${data.svgContent}</div>
  </body></html>`;
  _printHtml(html, data.boardName || "Campo Tattico");
}

// ─── Core print ───────────────────────────────────────────────────────────────
const CLOSE_BAR = `<div class="close-bar"><button class="close-btn" onclick="window.close()">✕ Chiudi</button></div>`;

function _printViaIframe(html: string) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(iframe);
  const cleanup = () => { try { document.body.removeChild(iframe); } catch {} };
  const doc = iframe.contentDocument;
  if (!doc || !iframe.contentWindow) { cleanup(); return; }
  doc.open();
  doc.write(html);
  doc.close();
  const cw = iframe.contentWindow;
  cw.addEventListener("afterprint", cleanup);
  setTimeout(() => { try { cw.focus(); cw.print(); } catch {} }, 500);
  // Safety net: never leave the iframe around forever
  setTimeout(cleanup, 120000);
}

function _isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && (navigator as any).maxTouchPoints > 1);
}

// iOS Safari: popups come up blank and window.print() outside a tap is ignored.
// Show the document in a full-screen in-page viewer with its own Stampa / Chiudi
// buttons — the print is triggered by a real tap, which Safari allows.
function _showIOSViewer(html: string) {
  const root = document.createElement("div");
  root.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;background:#fff;display:flex;flex-direction:column";
  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;gap:10px;justify-content:space-between;align-items:center;padding:calc(env(safe-area-inset-top,0px) + 10px) 12px 10px;background:#0E5A3C";
  const btn = (label: string, bg: string, color: string) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = `background:${bg};color:${color};border:none;border-radius:10px;padding:10px 18px;font-size:15px;font-weight:700`;
    return b;
  };
  const close = btn("✕ Chiudi", "#ffffff22", "#fff");
  const print = btn("🖨 Stampa / Salva PDF", "#D4AF37", "#000");
  bar.appendChild(close); bar.appendChild(print);
  const frame = document.createElement("iframe");
  frame.style.cssText = "flex:1;width:100%;border:0;background:#fff";
  root.appendChild(bar); root.appendChild(frame);
  document.body.appendChild(root);
  // Fit-to-phone: documents are laid out at A4 width (718px fit-page / 794px).
  // Scale the frame content down to the phone width so nothing is cut off
  // horizontally (labels included); the user can still pinch-zoom.
  const fitFrame = () => {
    try {
      const docW = html.includes('id="fitpage"') || html.includes("data-pdf-pages") ? FIT_W : 794;
      const avail = frame.clientWidth || window.innerWidth || docW;
      const s = Math.min(1, avail / docW);
      const d = frame.contentDocument;
      if (d?.body) {
        d.body.style.transform = s < 1 ? `scale(${s})` : "";
        d.body.style.transformOrigin = "top left";
        d.body.style.width = `${docW}px`;
      }
    } catch {}
  };
  frame.addEventListener("load", fitFrame);
  window.addEventListener("resize", fitFrame);
  // The app's touch/responder system (react-native-web) listens on document and can swallow
  // events for elements outside the React tree. Keep every pointer/touch event inside the
  // viewer, and bind the actions to both touchend and click (deduplicated).
  ["touchstart", "touchmove", "pointerdown", "pointerup", "mousedown", "mouseup"].forEach(ev =>
    root.addEventListener(ev, e => e.stopPropagation(), { passive: true }));
  root.style.touchAction = "manipulation";
  (root.style as any).pointerEvents = "auto";
  const bind = (el: HTMLElement, fn: () => void) => {
    let last = 0;
    const handler = (e: Event) => {
      e.stopPropagation();
      const now = Date.now();
      if (now - last < 600) return;
      last = now;
      fn();
    };
    el.addEventListener("touchend", e => { e.preventDefault(); handler(e); });
    el.addEventListener("click", handler);
    el.style.cursor = "pointer";
    (el.style as any).webkitTapHighlightColor = "transparent";
  };
  bind(close, () => { try { document.body.removeChild(root); } catch {} });
  bind(print, () => {
    try { frame.contentWindow?.focus(); frame.contentWindow?.print(); }
    catch { try { window.print(); } catch {} }
  });
  const doc = frame.contentDocument;
  if (doc) { doc.open(); doc.write(html); doc.close(); }
}

// ─── Real PDF generation ──────────────────────────────────────────────────────
function _safeFilename(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "CoachBoard";
  return clean.toLowerCase().endsWith(".pdf") ? clean : `${clean}.pdf`;
}

function _titleFromHtml(html: string): string {
  const m = html.match(/<title>([^<]*)<\/title>/i);
  return (m?.[1] ?? "CoachBoard").trim() || "CoachBoard";
}

// Fit-to-one-page WITHOUT CSS transforms (html2canvas mis-crops transformed
// elements, cutting the left edge). Widen the layout instead: text wraps
// less, and the PDF scales the captured image back to page width, so the
// visual result is identical. Returns the layout width to capture.
function _fitToOnePage(root: HTMLElement): number {
  const el = root.querySelector("#fitpage") as HTMLElement | null;
  if (!el) return FIT_W;
  const wrap = root.querySelector("#fitwrap") as HTMLElement | null;
  // Mai tagliare il contenuto: altezza libera con priorità massima, così
  // nessuna regola del foglio di stile può troncare il fondo pagina.
  if (wrap) { wrap.style.setProperty("height", "auto", "important"); wrap.style.setProperty("overflow", "visible", "important"); }
  el.style.transform = "none";
  el.style.width = `${FIT_W}px`;
  // Printable height with 10mm margins ≈ 1020px; keep a safety margin so
  // jsPDF never spills a blank second page.
  const targetH = FIT_H - 27;
  if (el.scrollHeight <= targetH) return FIT_W;
  for (let s = 0.99; s >= 0.3; s -= 0.01) {
    const w = Math.floor(FIT_W / s);
    el.style.width = `${w}px`;
    if (wrap) wrap.style.width = `${w}px`;
    if (el.scrollHeight * s <= targetH) return w;
  }
  // Nemmeno a scala minima sta in una pagina: non rimpicciolire/tagliare,
  // torna a larghezza piena e lascia che html2pdf pagini il contenuto.
  el.style.width = `${FIT_W}px`;
  if (wrap) wrap.style.width = `${FIT_W}px`;
  return FIT_W;
}

async function _waitForImages(root: HTMLElement, timeoutMs = 3000) {
  const imgs = Array.from(root.querySelectorAll("img"));
  await Promise.race([
    Promise.all(imgs.map(img => img.complete && img.naturalWidth > 0
      ? Promise.resolve()
      : new Promise<void>(res => { img.onload = () => res(); img.onerror = () => res(); }))),
    new Promise<void>(res => setTimeout(res, timeoutMs)),
  ]);
  try { await (document as any).fonts?.ready; } catch {}
}

async function _generatePdfBlobWeb(html: string, filename: string, scale = 2): Promise<Blob> {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const css = Array.from(parsed.querySelectorAll("style")).map(s => s.textContent ?? "").join("\n")
    .replace(/(^|[}\s])body\s*\{/g, "$1.cb-pdf-root {");
  const isFit = !!parsed.querySelector("#fitpage");
  const isPages = !!parsed.querySelector("[data-pdf-pages]") || parsed.body.hasAttribute("data-pdf-pages");
  let width = isFit || isPages ? FIT_W : 794;

  const host = document.createElement("div");
  // Keep the render on-screen (invisible) — far off-screen positioning
  // breaks html2canvas cropping in some browsers.
  host.style.cssText = "position:fixed;left:0;top:0;background:#fff;z-index:-1;opacity:0;pointer-events:none";
  const style = document.createElement("style");
  style.textContent = css;
  const root = document.createElement("div");
  root.className = "cb-pdf-root";
  root.style.cssText = `width:${width}px;background:#fff`;
  root.innerHTML = parsed.body.innerHTML;
  host.appendChild(style);
  host.appendChild(root);
  document.body.appendChild(host);
  try {
    await _waitForImages(root);
    root.querySelectorAll("img").forEach((img) => {
      const el = img as HTMLImageElement;
      if (!el.complete || el.naturalWidth === 0) el.remove();
    });
    if (isFit) {
      width = _fitToOnePage(root);
      root.style.width = `${width}px`;
    }
    await new Promise(res => setTimeout(res, 150));
    // @ts-ignore - html2pdf.js ships no TypeScript types
    const html2pdf = (await import("html2pdf.js")).default;
    const blob: Blob = await Promise.race([
      html2pdf().set({
      filename,
      margin: isFit || isPages ? [10, 10, 10, 10] : [8, 8, 8, 8],
      image: { type: "jpeg", quality: 0.98 },
      html2canvas: { scale, useCORS: true, logging: false, width, windowWidth: width, x: 0, y: 0, scrollX: 0, scrollY: 0 },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["css", "legacy"] },
    }).from(root).outputPdf("blob"),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("PDF timeout")), 15000)),
    ]);
    if (!blob || blob.size === 0) throw new Error("Empty PDF");
    return blob;
  } finally {
    try { document.body.removeChild(host); } catch {}
  }
}

async function _deliverPdfWeb(blob: Blob, filename: string) {
  if (_isIOS()) {
    const url = URL.createObjectURL(blob);
    const root = document.createElement("div");
    root.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:24px";
    const box = document.createElement("div");
    box.style.cssText = "background:#fff;border-radius:18px;padding:24px;max-width:360px;width:100%;text-align:center;font-family:-apple-system,BlinkMacSystemFont,sans-serif";
    box.innerHTML = `<div style="font-size:19px;font-weight:800;margin-bottom:8px">PDF pronto</div><div style="font-size:14px;color:#555;margin-bottom:18px;overflow-wrap:anywhere">${filename.replace(/[<>&"]/g, "")}</div>`;
    const open = document.createElement("a");
    open.href = url; open.target = "_blank"; open.rel = "noopener";
    open.textContent = "Apri / Salva PDF";
    open.style.cssText = "display:block;background:#0E5A3C;color:#fff;text-decoration:none;border-radius:12px;padding:15px;font-size:16px;font-weight:800";
    const close = document.createElement("button");
    close.textContent = "Chiudi";
    close.style.cssText = "margin-top:12px;background:none;border:none;color:#555;font-size:15px;font-weight:700;padding:8px";
    close.onclick = () => { root.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
    box.appendChild(open); box.appendChild(close); root.appendChild(box); document.body.appendChild(root);
    return;
  }
  const file = new File([blob], filename, { type: "application/pdf" });
  const nav = navigator as any;
  const standalone = typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches;
  if ((_isIOS() || standalone) && typeof nav.canShare === "function" && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: filename });
      return;
    } catch (e: any) {
      if (e?.name === "AbortError") return; // user dismissed the share sheet
      // fall through to open/download
    }
  }
  const url = URL.createObjectURL(blob);
  if (_isIOS()) {
    const w = window.open(url, "_blank");
    if (w) { setTimeout(() => URL.revokeObjectURL(url), 60000); return; }
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function _exportPdfNative(html: string) {
  const Print = await import("expo-print");
  const Sharing = await import("expo-sharing");
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Condividi PDF" });
  }
}

function _printHtml(html: string, filename?: string) {
  const name = _safeFilename(filename || _titleFromHtml(html));
  if (Platform.OS !== "web") {
    _exportPdfNative(html).catch(() => { /* native fallback: nothing else available */ });
    return;
  }
  if (typeof window === "undefined") return;
  _generatePdfBlobWeb(html, name, 1.5)
    .then(blob => _deliverPdfWeb(blob, name))
    .catch(() => _printHtmlLegacy(html));
}

function _printHtmlLegacy(html: string) {
  if (typeof window === "undefined") return;
  if (_isIOS()) { _showIOSViewer(html); return; }
  // Inject close bar after <body>
  const htmlWithClose = html.replace(/<body>/, `<body>${CLOSE_BAR}`);
  let w: Window | null = null;
  try { w = window.open("", "_blank", "width=800,height=900"); } catch { w = null; }
  // Popup blocked (returns null, or a window that is already closed) → print through a hidden iframe
  if (!w || w.closed || typeof w.document === "undefined") {
    _printViaIframe(html); // no close bar needed: it's not a visible window
    return;
  }
  let printed = false;
  const doPrint = () => { if (printed) return; printed = true; try { w!.focus(); w!.print(); } catch {} };
  w.document.open();
  w.document.write(htmlWithClose);
  w.document.close();
  w.onload = doPrint;
  setTimeout(doPrint, 800);
}
