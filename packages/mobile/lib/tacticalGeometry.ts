/**
 * Geometria pura del Campo Tattico (nessuna dipendenza React Native: testabile).
 *
 * Le coordinate di pedine/frecce/testi sono salvate in pixel rispetto a
 * fieldW/fieldH dello schema (formato storico, compatibile con server e PDF).
 * La proporzionalità al resize è garantita riscalando le coordinate in modo
 * normalizzato (x/fieldW, y/fieldH) ogni volta che il campo cambia misura:
 * la posizione relativa sul campo non cambia mai, a nessuna larghezza.
 */

export type FieldType = "full" | "half" | "threequarter";

/** Altezza = larghezza * ratio, per tipo di campo. */
export const FIELD_RATIOS: Record<FieldType, number> = {
  full: 1.55,
  half: 0.85,
  threequarter: 1.18,
};

/** Su desktop il campo resta leggibile e centrato: mai più largo di così. */
export const FIELD_MAX_WIDTH = 560;
/** Margine orizzontale totale attorno al campo (16px per lato). */
export const FIELD_HORIZONTAL_PADDING = 32;
/** Larghezza di riferimento storica (schermo 375 - margini), solo fallback. */
export const FIELD_REFERENCE_WIDTH = 343;

export interface FieldDims { w: number; h: number }

export function fieldHeightForWidth(w: number, fieldType: FieldType): number {
  return w * FIELD_RATIOS[fieldType];
}

/**
 * Misura del campo che entra nell'area disponibile preservando SEMPRE il
 * rapporto d'aspetto: se l'altezza disponibile è poca, si restringe la
 * larghezza (prima il campo veniva schiacciato in verticale, con pedine
 * fuori posto e fieldH salvata incoerente con le coordinate).
 */
export function fitField(
  areaW: number,
  areaH: number,
  fieldType: FieldType,
  opts?: { maxWidth?: number; horizontalPadding?: number }
): FieldDims {
  const ratio = FIELD_RATIOS[fieldType];
  const maxWidth = opts?.maxWidth ?? FIELD_MAX_WIDTH;
  const padding = opts?.horizontalPadding ?? FIELD_HORIZONTAL_PADDING;
  let w: number;
  if (areaW > 0) {
    w = Math.min(maxWidth, Math.max(1, areaW - padding));
  } else if (areaH > 0) {
    w = Math.min(maxWidth, areaH / ratio);
  } else {
    w = Math.min(maxWidth, FIELD_REFERENCE_WIDTH);
  }
  if (areaH > 0) w = Math.min(w, areaH / ratio);
  // Arrotonda per difetto: micro-variazioni di layout (<1px) non devono far
  // scattare un riscalamento a ogni render, e l'altezza non supera mai l'area.
  w = Math.max(1, Math.floor(w));
  return { w, h: Math.round(w * ratio * 100) / 100 };
}

export function clamp(v: number, min: number, max: number): number {
  if (max < min) return (min + max) / 2;
  return Math.max(min, Math.min(max, v));
}

/** Posizione normalizzata 0..1 (può uscire dall'intervallo se fuori campo). */
export function normalizeCoord(v: number, size: number): number {
  return size > 0 ? v / size : 0;
}

export interface XY { x: number; y: number }
export interface LineCoords { x1: number; y1: number; x2: number; y2: number }

/** Riscala punti (pedine/testi) da una misura campo all'altra, proporzionalmente. */
export function rescalePoints<T extends XY>(points: T[], from: FieldDims, to: FieldDims): T[] {
  if (from.w <= 0 || from.h <= 0) return points;
  const sx = to.w / from.w;
  const sy = to.h / from.h;
  if (sx === 1 && sy === 1) return points;
  return points.map(p => ({ ...p, x: p.x * sx, y: p.y * sy }));
}

/** Riscala frecce/linee da una misura campo all'altra, proporzionalmente. */
export function rescaleLines<T extends LineCoords>(lines: T[], from: FieldDims, to: FieldDims): T[] {
  if (from.w <= 0 || from.h <= 0) return lines;
  const sx = to.w / from.w;
  const sy = to.h / from.h;
  if (sx === 1 && sy === 1) return lines;
  return lines.map(l => ({ ...l, x1: l.x1 * sx, y1: l.y1 * sy, x2: l.x2 * sx, y2: l.y2 * sy }));
}

/**
 * Posizione durante un drag: la partenza è normalizzata, così se il campo
 * cambia misura a metà trascinamento (rotazione/resize) la pedina resta
 * sotto il dito senza salti. `deltaPx` è lo spostamento in pixel schermo.
 */
export function dragCoord(startNormalized: number, deltaPx: number, fieldSize: number, margin: number): number {
  return clamp(startNormalized * fieldSize + deltaPx, margin, fieldSize - margin);
}
