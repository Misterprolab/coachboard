/**
 * Date e orari in italiano, ovunque.
 * Internamente le date restano ISO "AAAA-MM-GG" e gli orari "HH:MM";
 * a video si mostrano sempre come "12 dic 2026".
 */
export const MONTHS_IT_SHORT = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
export const MONTHS_IT_LONG = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
export const WEEKDAYS_IT = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];

/** "2026-12-12" → "12 dic 2026" */
export function formatDateIt(iso?: string | null): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const [, y, mo, d] = m;
  const mi = parseInt(mo, 10) - 1;
  if (mi < 0 || mi > 11) return iso;
  return `${parseInt(d, 10)} ${MONTHS_IT_SHORT[mi]} ${y}`;
}

/** "2026-12-12" → "sab 12 dic 2026" */
export function formatDateItFull(iso?: string | null): string {
  if (!iso) return "—";
  const dt = parseIsoDate(iso);
  if (!dt) return formatDateIt(iso);
  const wd = WEEKDAYS_IT[(dt.getDay() + 6) % 7];
  return `${wd} ${formatDateIt(iso)}`;
}

/** timestamp ms → "12 dic 2026" */
export function formatTsIt(ts?: number | null): string {
  if (!ts) return "—";
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS_IT_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

export function parseIsoDate(iso?: string | null): Date | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  return isNaN(d.getTime()) ? null : d;
}

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoDate(iso) ?? new Date();
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

/** Giorni interi da oggi alla scadenza (negativo se scaduta). */
export function daysUntil(ts?: number | null): number | null {
  if (!ts) return null;
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = new Date(ts);
  const startEnd = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
  return Math.round((startEnd - startToday) / 86400000);
}
