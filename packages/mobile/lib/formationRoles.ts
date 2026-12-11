/**
 * Ruoli in campo derivati dalla posizione sul campo.
 *
 * Convenzione coordinate (campo verticale, portiere in basso, attacco in alto):
 * - x: 0 = sinistra dello schermo, 100 = destra. Chi attacca verso l'alto ha
 *   il lato sinistro a sinistra dello schermo: x piccolo = sinistro
 *   (TS/ES/AS/DCS), x grande = destro (TD/ED/AD/DCD).
 * - y: 0 = alto (attacco), 100 = basso (propria porta). Il portiere sta a
 *   y ≈ 88, la difesa a y ≈ 66-68, l'attacco a y ≈ 18-22.
 *
 * Algoritmo:
 * 1. Il portiere è il giocatore con y >= 80 (o con ruolo salvato POR più in basso).
 * 2. I giocatori di movimento vengono raggruppati in linee per y vicine
 *    (scarto <= 6 punti percentuali = stessa linea), ordinate dalla difesa
 *    all'attacco.
 * 3. La prima linea è la difesa, l'ultima è l'attacco; con 4+ linee la
 *    penultima è la linea avanzata di centrocampo (TRQ/esterni), le altre
 *    sono centrocampo.
 * 4. Dentro ogni linea i giocatori sono ordinati per x crescente
 *    (sinistra → destra) e ricevono le etichette della tabella qui sotto.
 *
 * Tabella etichette per linea (da sinistra a destra):
 * - Difesa:   1:[DC] 2:[DC,DC] 3:[DCS,DC,DCD] 4:[TS,DC,DC,TD]
 *             5:[TS,DCS,DC,DCD,TD] 6:[TS,DCS,DC,DC,DCD,TD]
 * - Centrocampo: 1:[CDC] 2:[CDC,CDC] 3:[CC,CDC,CC] 4:[ES,CC,CC,ED]
 *             5:[ES,CC,CDC,CC,ED]
 * - Linea avanzata (trequarti): 1:[TRQ] 2:[TRQ,TRQ] 3:[ES,TRQ,ED]
 *             4:[ES,TRQ,TRQ,ED] 5:[ES,CC,TRQ,CC,ED]
 * - Attacco:  1:[PC] 2:[PC,PC] 3:[AS,PC,AD] 4:[AS,PC,PC,AD]
 *             5:[AS,PC,PC,PC,AD]
 *
 * Override manuale: se `manualRole` è valorizzato (il mister ha scelto il
 * ruolo a mano), vince sempre sulla derivazione automatica.
 */

export type RoleSlot = {
  playerId: string;
  x: number;
  y: number;
  /** Ruolo scelto manualmente dal mister: se presente, vince sull'automatico. */
  manualRole?: string | null;
  /** Ruolo salvato in precedenza (usato solo per riconoscere il portiere). */
  storedRole?: string | null;
};

const DEFENSE: Record<number, string[]> = {
  1: ["DC"],
  2: ["DC", "DC"],
  3: ["DCS", "DC", "DCD"],
  4: ["TS", "DC", "DC", "TD"],
  5: ["TS", "DCS", "DC", "DCD", "TD"],
  6: ["TS", "DCS", "DC", "DC", "DCD", "TD"],
};

const MIDFIELD: Record<number, string[]> = {
  1: ["CDC"],
  2: ["CDC", "CDC"],
  3: ["CC", "CDC", "CC"],
  4: ["ES", "CC", "CC", "ED"],
  5: ["ES", "CC", "CDC", "CC", "ED"],
  6: ["ES", "CC", "CDC", "CDC", "CC", "ED"],
};

const ADVANCED: Record<number, string[]> = {
  1: ["TRQ"],
  2: ["TRQ", "TRQ"],
  3: ["ES", "TRQ", "ED"],
  4: ["ES", "TRQ", "TRQ", "ED"],
  5: ["ES", "CC", "TRQ", "CC", "ED"],
  6: ["ES", "CC", "TRQ", "TRQ", "CC", "ED"],
};

const ATTACK: Record<number, string[]> = {
  1: ["PC"],
  2: ["PC", "PC"],
  3: ["AS", "PC", "AD"],
  4: ["AS", "PC", "PC", "AD"],
  5: ["AS", "PC", "PC", "PC", "AD"],
  6: ["AS", "PC", "PC", "PC", "PC", "AD"],
};

function labelsFor(table: Record<number, string[]>, count: number): string[] {
  if (table[count]) return table[count];
  // Linee insolitamente numerose: estremi dalla tabella più grande, centro ripetuto.
  const base = table[6];
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    if (i === 0) out.push(base[0]);
    else if (i === count - 1) out.push(base[base.length - 1]);
    else out.push(base[Math.min(2, base.length - 1)]);
  }
  return out;
}

type LineKind = "defense" | "midfield" | "advanced" | "attack";

function lineKind(index: number, total: number): LineKind {
  if (total <= 1) return "midfield";
  if (index === 0) return "defense";
  if (index === total - 1) return "attack";
  if (total >= 4 && index === total - 2) return "advanced";
  return "midfield";
}

const TABLE_BY_KIND: Record<LineKind, Record<number, string[]>> = {
  defense: DEFENSE,
  midfield: MIDFIELD,
  advanced: ADVANCED,
  attack: ATTACK,
};

/**
 * Deriva il ruolo automatico di ogni titolare dalle coordinate.
 * Restituisce una mappa playerId → ruolo derivato (senza override manuali).
 */
export function deriveRoles(slots: RoleSlot[]): Map<string, string> {
  const result = new Map<string, string>();
  if (slots.length === 0) return result;

  // Portiere: y più bassa sul campo (y grande), soglia 80; in mancanza,
  // il giocatore con ruolo salvato POR più in basso.
  let gk: RoleSlot | null = null;
  const byYDesc = [...slots].sort((a, b) => b.y - a.y);
  if (byYDesc[0].y >= 80) gk = byYDesc[0];
  else {
    const stored = byYDesc.find(s => s.storedRole === "POR");
    if (stored) gk = stored;
  }
  if (gk) result.set(gk.playerId, "POR");

  const outfield = slots.filter(s => s !== gk);
  // Raggruppa in linee: ordinati per y decrescente (difesa → attacco),
  // una nuova linea inizia quando lo scarto dal precedente supera 6 punti.
  const sorted = [...outfield].sort((a, b) => b.y - a.y);
  const lines: RoleSlot[][] = [];
  for (const s of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[last.length - 1].y - s.y) <= 6) last.push(s);
    else lines.push([s]);
  }

  lines.forEach((line, li) => {
    const kind = lineKind(li, lines.length);
    const labels = labelsFor(TABLE_BY_KIND[kind], line.length);
    [...line].sort((a, b) => a.x - b.x).forEach((s, i) => {
      result.set(s.playerId, labels[i]);
    });
  });

  return result;
}

/**
 * Ruolo effettivo da mostrare/salvare: l'override manuale vince sempre,
 * altrimenti vale il ruolo derivato dalla posizione.
 */
export function effectiveRoles(slots: RoleSlot[]): Map<string, string> {
  const derived = deriveRoles(slots);
  const out = new Map<string, string>();
  for (const s of slots) {
    out.set(s.playerId, s.manualRole ? s.manualRole : (derived.get(s.playerId) ?? s.storedRole ?? ""));
  }
  return out;
}
