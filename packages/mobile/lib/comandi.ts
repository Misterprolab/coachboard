/**
 * Comandi Partita — struttura fissa della scheda di Giacomo.
 * Stesse sezioni, stesse righe, stesso ordine della scheda cartacea.
 * Semantica: più giocatori in una riga = TUTTI svolgono quel compito
 * (mostrati uniti da "/"); un giocatore può stare in due compiti della
 * stessa situazione (scelta situazionale), senza blocchi.
 */
export type ComandiRow = { key: string; label: string };
export type ComandiSection = { key: string; title: string; rows: ComandiRow[] };

export const COMANDI_STRUCTURE: ComandiSection[] = [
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
export function comandiProgress(data: ComandiData): { filled: number; total: number } {
  let total = 0, filled = 0;
  for (const sec of COMANDI_STRUCTURE) {
    for (const r of sec.rows) {
      total++;
      if ((data.assignments[rowKey(sec.key, r.key)] ?? []).length > 0) filled++;
    }
  }
  return { filled, total };
}

/** Cognome (ultima parola) per la scheda stampata, come sulla carta. */
export function surnameOf(name: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : name;
}
