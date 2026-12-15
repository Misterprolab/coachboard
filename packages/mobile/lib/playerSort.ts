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

// ─── Nome/cognome strutturati + inversione autonoma ─────────────────────────
// Il giocatore può essere visualizzato "Nome Cognome" o "Cognome Nome"
// (nameOrder). Nome e cognome veri restano separati: ordinamento, Comandi
// e PDF usano sempre il cognome vero, qualunque sia l'ordine mostrato.

export type NameOrder = "first-last" | "last-first";

export interface StructuredName {
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  nameOrder?: string | null;
  surname?: string | null;
}

export function splitFullName(fullName: string | null | undefined): { firstName: string; lastName: string } {
  const parts = String(fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

export function playerFirstName(p: StructuredName | null | undefined): string {
  if (p?.firstName?.trim()) return p.firstName.trim();
  if (p?.lastName?.trim()) return "";
  const split = splitFullName(p?.name);
  return p?.nameOrder === "last-first" && split.lastName ? split.lastName : split.firstName;
}

export function playerLastName(p: StructuredName | null | undefined): string {
  if (p?.lastName?.trim()) return p.lastName.trim();
  if (p?.surname?.trim() && p?.firstName?.trim()) return p.surname.trim();
  const split = splitFullName(p?.name);
  return p?.nameOrder === "last-first" && split.lastName ? split.firstName : split.lastName;
}

/** Cognome vero del giocatore (per ordinamento/Comandi/PDF), ordine a parte. */
export function playerSurname(p: StructuredName | null | undefined): string {
  return playerLastName(p) || playerFirstName(p);
}

export function displayPlayerName(p: StructuredName | null | undefined): string {
  const first = playerFirstName(p), last = playerLastName(p);
  if (!first) return last || String(p?.name ?? "");
  if (!last) return first;
  return p?.nameOrder === "last-first" ? `${last} ${first}` : `${first} ${last}`;
}

/** Anteprima nome invertito: "Mario Rossi" → "Rossi Mario" (e viceversa). */
export function swappedDisplayName(p: StructuredName | null | undefined): string {
  const first = playerFirstName(p), last = playerLastName(p);
  if (!first || !last) return displayPlayerName(p);
  return p?.nameOrder === "last-first" ? `${first} ${last}` : `${last} ${first}`;
}

export function comparePlayersBySurname(a: StructuredName, b: StructuredName): number {
  const opts: Intl.CollatorOptions = { sensitivity: "base" };
  const s = playerSurname(a).localeCompare(playerSurname(b), "it", opts);
  if (s !== 0) return s;
  return playerFirstName(a).localeCompare(playerFirstName(b), "it", opts);
}
