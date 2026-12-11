/**
 * Ordinamento giocatori per COGNOME.
 * Convenzione: i nomi sono inseriti come "Nome Cognome" (eventuali cognomi
 * composti — "Mario De Rossi" — mantengono tutte le parole dopo il nome).
 */

export function surnameOf(fullName: string | null | undefined): string {
  const parts = String(fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  return parts.slice(1).join(" ");
}

export function firstNameOf(fullName: string | null | undefined): string {
  const parts = String(fullName ?? "").trim().split(/\s+/).filter(Boolean);
  return parts.length <= 1 ? "" : parts[0];
}

/** Comparatore: cognome, poi nome. Case/accent insensitive. */
export function compareBySurname(aName: string | null | undefined, bName: string | null | undefined): number {
  const opts: Intl.CollatorOptions = { sensitivity: "base" };
  const s = surnameOf(aName).localeCompare(surnameOf(bName), "it", opts);
  if (s !== 0) return s;
  return firstNameOf(aName).localeCompare(firstNameOf(bName), "it", opts);
}

/** Ordina (copia) una lista di oggetti con campo `name` per cognome. */
export function sortBySurname<T extends { name?: string | null }>(list: T[]): T[] {
  return [...list].sort((a, b) => compareBySurname(a.name, b.name));
}

// ─── Ordinamento per NUMERO DI MAGLIA ────────────────────────────────────────
// Convenzione foglio partita: titolari e panchina in ordine di numero
// crescente; chi non ha numero va in fondo; a parità di numero (duplicati)
// decide il cognome.

/** Valore numerico di un numero maglia (number|string|null) — null se assente/non valido. */
export function jerseyNumValue(n: number | string | null | undefined): number | null {
  if (n == null) return null;
  const v = typeof n === "number" ? n : parseInt(String(n).trim(), 10);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Comparatore per numero maglia: crescente, senza numero in fondo, pari numero → cognome. */
export function compareByJerseyNumber(
  aNum: number | string | null | undefined,
  aName: string | null | undefined,
  bNum: number | string | null | undefined,
  bName: string | null | undefined,
): number {
  const av = jerseyNumValue(aNum);
  const bv = jerseyNumValue(bNum);
  if (av == null && bv == null) return compareBySurname(aName, bName);
  if (av == null) return 1;
  if (bv == null) return -1;
  if (av !== bv) return av - bv;
  return compareBySurname(aName, bName);
}

/** Ordina (copia) per numero maglia usando gli estrattori forniti. */
export function sortByJerseyNumber<T>(
  list: T[],
  getNum: (item: T) => number | string | null | undefined,
  getName: (item: T) => string | null | undefined,
): T[] {
  return [...list].sort((a, b) => compareByJerseyNumber(getNum(a), getName(a), getNum(b), getName(b)));
}
