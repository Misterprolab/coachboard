/**
 * Comandi Partita — struttura della scheda di Giacomo.
 * La struttura è personalizzabile dal coach (GET/PUT /comandi-structure);
 * DEFAULT_COMANDI_STRUCTURE è la scheda standard di partenza, usata come
 * fallback finché la struttura salvata non è caricata (o su app nativa).
 * Semantica: più giocatori in una riga = TUTTI svolgono quel compito
 * (mostrati uniti da "/"); un giocatore può stare in due compiti della
 * stessa situazione (scelta situazionale), senza blocchi.
 */
export type ComandiRow = { key: string; label: string };
export type ComandiSection = { key: string; title: string; rows: ComandiRow[] };

export const DEFAULT_COMANDI_STRUCTURE: ComandiSection[] = [
  { key: "corner_off", title: "Calci d'angolo — Offensivi", rows: [
    { key: "batte_dx", label: "Batte da DX" }, { key: "batte_sx", label: "Batte da SX" },
    { key: "treno", label: "Treno" }, { key: "secondo_palo", label: "Secondo palo" },
    { key: "limite", label: "Limite" }, { key: "blocco", label: "Blocco" },
    { key: "scambio", label: "Scambio" }, { key: "si_libera", label: "Si libera" },
    { key: "dietro_copertura", label: "Dietro / Copertura" },
  ]},
  { key: "corner_def", title: "Calci d'angolo — Difensivi", rows: [
    { key: "zona1", label: "Zona 1" }, { key: "zona_centro", label: "Zona centro" },
    { key: "zona2", label: "Zona 2" }, { key: "cerca_palla", label: "Cerca palla" },
    { key: "marcatura_uomo", label: "Marcatura uomo" }, { key: "corto", label: "Corto" },
    { key: "limite", label: "Limite" }, { key: "palo", label: "Palo" }, { key: "alto", label: "Alto" },
  ]},
  { key: "pun_lat", title: "Punizioni laterali / 3-4", rows: [
    { key: "batte_dx", label: "Batte da DX" }, { key: "batte_sx", label: "Batte da SX" },
    { key: "attacco_area", label: "Attacco area" }, { key: "limite", label: "Limite" },
    { key: "dietro_copertura", label: "Dietro / Copertura" },
  ]},
  { key: "pun_tiro", title: "Punizione zona tiro", rows: [
    { key: "battitore", label: "Battitore" }, { key: "disturba_barriera", label: "Disturba barriera" },
    { key: "attacco_laterale", label: "Attacco laterale" },
  ]},
  { key: "rigoristi", title: "Rigoristi", rows: [
    { key: "rig1", label: "Rigorista 1" }, { key: "rig2", label: "Rigorista 2" }, { key: "rig3", label: "Rigorista 3" },
  ]},
  { key: "barriera", title: "Barriera", rows: [
    { key: "bar1", label: "Barriera 1" }, { key: "bar2", label: "Barriera 2" }, { key: "bar3", label: "Barriera 3" },
    { key: "bar4", label: "Barriera 4" }, { key: "bar5", label: "Barriera 5" }, { key: "rimane_alto", label: "Rimane alto" },
  ]},
];

/** Alias per compatibilità con il codice esistente. */
export const COMANDI_STRUCTURE: ComandiSection[] = DEFAULT_COMANDI_STRUCTURE;

export type ComandiData = {
  assignments: Record<string, string[]>;
  rowNotes: Record<string, string>;
  matchNotes: string | null;
  updatedAt?: number | null;
};

export const EMPTY_COMANDI: ComandiData = { assignments: {}, rowNotes: {}, matchNotes: null };

export function rowKey(sectionKey: string, row: string): string {
  return `${sectionKey}.${row}`;
}

/** Conta le righe compilate (per indicatori di completezza). */
export function comandiProgress(structure: ComandiSection[], data: ComandiData): { filled: number; total: number } {
  let total = 0, filled = 0;
  for (const sec of structure) {
    for (const r of sec.rows) {
      total++;
      if ((data.assignments[rowKey(sec.key, r.key)] ?? []).length > 0) filled++;
    }
  }
  return { filled, total };
}

/**
 * Cognome per la scheda stampata. Se il giocatore ha nome/cognome strutturati
 * usa il cognome vero anche con ordine visualizzato invertito ("Rossi Mario"
 * → "Rossi"); con la sola stringa storica vale l'ultima parola.
 */
export function surnameOf(player: string | { name?: string | null; firstName?: string | null; lastName?: string | null; nameOrder?: string | null; surname?: string | null } | null | undefined): string {
  if (player && typeof player === "object") {
    if (player.lastName?.trim()) return player.lastName.trim();
    if (player.surname?.trim() && player.firstName?.trim()) return player.surname.trim();
    const parts = (player.name ?? "").trim().split(/\s+/).filter(Boolean);
    if (player.nameOrder === "last-first" && parts.length > 1) return parts.slice(0, -1).join(" ");
    return parts.length > 0 ? parts[parts.length - 1] : "";
  }
  const parts = (player ?? "").trim().split(/\s+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : (player ?? "");
}

// ─── Personalizzazione struttura ─────────────────────────────────────────────
// Le chiavi sono gli id stabili a cui le assegnazioni restano ancorate:
// rinominare o spostare un compito NON cambia la sua chiave, così le
// assegnazioni di tutte le partite restano intatte.

function randomSuffix(): string {
  return (
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 10) +
    Math.random().toString(36).slice(2, 6)
  ).replace(/[^a-zA-Z0-9]/g, "");
}

/** Nuova chiave stabile per una sezione creata dal coach (es. "s_m3x9k2ab"). */
export function newSectionKey(): string {
  return `s_${randomSuffix()}`.slice(0, 64);
}

/** Nuova chiave stabile per un compito creato dal coach (es. "r_m3x9k2ab"). */
export function newRowKey(): string {
  return `r_${randomSuffix()}`.slice(0, 64);
}

/** Copia profonda della struttura (per la bozza in modifica). */
export function cloneStructure(s: ComandiSection[]): ComandiSection[] {
  return s.map((sec) => ({
    key: sec.key,
    title: sec.title,
    rows: sec.rows.map((r) => ({ key: r.key, label: r.label })),
  }));
}

const KEY_RE = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Valida la struttura con le stesse regole del server.
 * Ritorna un messaggio d'errore in italiano, oppure null se è valida.
 */
export function validateStructureClient(s: ComandiSection[]): string | null {
  if (!Array.isArray(s) || s.length < 1) return "La scheda deve avere almeno una sezione.";
  if (s.length > 12) return "Puoi avere al massimo 12 sezioni.";
  const sectionKeys = new Set<string>();
  let totalRows = 0;
  for (const sec of s) {
    if (!sec || typeof sec.key !== "string" || !KEY_RE.test(sec.key)) return "Una sezione ha un identificativo non valido.";
    if (sectionKeys.has(sec.key)) return "Ci sono sezioni duplicate.";
    sectionKeys.add(sec.key);
    const title = (sec.title ?? "").trim();
    if (!title) return "Ogni sezione deve avere un nome.";
    if (title.length > 80) return `Il nome di sezione «${title.slice(0, 30)}…» è troppo lungo (massimo 80 caratteri).`;
    if (!Array.isArray(sec.rows)) return `La sezione «${title}» non è valida.`;
    if (sec.rows.length > 30) return `La sezione «${title}» ha troppi compiti (massimo 30).`;
    const rowKeys = new Set<string>();
    for (const r of sec.rows) {
      totalRows++;
      if (!r || typeof r.key !== "string" || !KEY_RE.test(r.key)) return `Un compito in «${title}» ha un identificativo non valido.`;
      if (rowKeys.has(r.key)) return `Ci sono compiti duplicati in «${title}».`;
      rowKeys.add(r.key);
      const label = (r.label ?? "").trim();
      if (!label) return `Ogni compito in «${title}» deve avere un nome.`;
      if (label.length > 80) return `Il compito «${label.slice(0, 30)}…» è troppo lungo (massimo 80 caratteri).`;
    }
  }
  if (totalRows > 120) return "La scheda ha troppi compiti (massimo 120 in totale).";
  return null;
}
