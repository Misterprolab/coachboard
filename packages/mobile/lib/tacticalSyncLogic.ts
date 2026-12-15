/**
 * Logica pura di sincronizzazione schemi tattici (nessuna dipendenza React
 * Native / rete: testabile con bun). tacticalSync.ts la usa per coda offline,
 * merge server+pending e risoluzione conflitti.
 *
 * Modello conflitti (documentato, volutamente semplice):
 * - Ogni modifica offline è un'operazione in coda (upsert completo, patch
 *   nome/preferito, delete) con timestamp `at`.
 * - Le operazioni sullo stesso schema si fondono (coalescing): resta solo
 *   l'ultima intenzione, così una cancellazione non può essere annullata da
 *   un upsert più vecchio rimasto in coda e viceversa.
 * - Upsert completo vs versione server più recente (savedAt maggiore, es.
 *   modificata da un altro dispositivo dopo la modifica offline): vince il
 *   server, l'upsert in coda viene scartato (last-write-wins per timestamp;
 *   orologi dispositivo/server molto sfasati possono ribaltare l'esito).
 * - Delete vs schema modificato sul server DOPO la cancellazione offline:
 *   la cancellazione viene annullata, lo schema resta.
 * - Patch nome/preferito: applicata sempre (tocca solo quei campi, non
 *   sovrascrive mai pedine/frecce più recenti dal server).
 */
import { FIELD_RATIOS, type FieldType } from "./tacticalGeometry";

export type { FieldType };

export interface SchemePlayer { id: number; x: number; y: number; label: string; color: string; team: string }
export interface SchemeLine { id: number; x1: number; y1: number; x2: number; y2: number; type: "arrow" | "line" }
export interface SchemeText { id: number; x: number; y: number; text: string }

export interface TacticalScheme {
  id: string;            // id server (UUID) o id locale se non ancora sincronizzato
  clientId?: string | null;
  name: string;
  formation: string;
  fieldType: FieldType;
  favorite?: boolean;
  category?: string;
  notes?: string;
  players: SchemePlayer[];   // coordinate in pixel rispetto a fieldW/fieldH
  lines: SchemeLine[];
  fieldTexts: SchemeText[];
  fieldW: number;
  fieldH: number;
  savedAt: number;
  pendingSync?: boolean;
  /** Ultimo errore non ritentabile (es. validazione): copia locale da risalvare a mano. */
  syncError?: string;
}

export interface SchemeMetaPatch { name?: string; favorite?: boolean }

export type QueueOp =
  | { kind: "upsert"; opId: string; at: number; scheme: TacticalScheme }
  | { kind: "patch"; opId: string; at: number; id: string; clientId?: string | null; patch: SchemeMetaPatch; fallback: TacticalScheme }
  | { kind: "delete"; opId: string; at: number; id: string; clientId?: string | null };

export const MAX_QUEUE_OPS = 100;

export function isServerSchemeId(id: string | null | undefined): boolean {
  return !!id && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id);
}

/** Identità di uno schema: id server oppure clientId locale. */
export function schemeMatches(sch: { id: string; clientId?: string | null }, id: string, clientId?: string | null): boolean {
  if (sch.id === id) return true;
  if (clientId && (sch.id === clientId || sch.clientId === clientId)) return true;
  if (sch.clientId && sch.clientId === id) return true;
  return false;
}

function opMatchesScheme(op: QueueOp, id: string, clientId?: string | null): boolean {
  if (op.kind === "upsert") return schemeMatches(op.scheme, id, clientId);
  return schemeMatches({ id: op.id, clientId: op.clientId }, id, clientId);
}

function opIdentity(op: QueueOp): { id: string; clientId?: string | null } {
  return op.kind === "upsert"
    ? { id: op.scheme.id, clientId: op.scheme.clientId }
    : { id: op.id, clientId: op.clientId };
}

/** Limita la coda scartando prima gli upsert/patch più vecchi, mai i delete. */
export function capQueue(queue: QueueOp[], max: number = MAX_QUEUE_OPS): QueueOp[] {
  if (queue.length <= max) return queue;
  const result = [...queue];
  while (result.length > max) {
    const idx = result.findIndex(op => op.kind !== "delete");
    result.splice(idx >= 0 ? idx : 0, 1);
  }
  return result;
}

/**
 * Aggiunge un'operazione fondendola con quelle esistenti sullo stesso schema:
 * - upsert sostituisce upsert/patch precedenti (ma non un delete precedente:
 *   delete+upsert = ricrea, l'ordine va conservato);
 * - patch si fonde nell'upsert in coda o nella patch precedente; se c'è un
 *   delete in coda lo schema è destinato a sparire e la patch è inutile;
 * - delete rimuove upsert/patch precedenti (niente resurrezioni).
 */
export function coalesceQueue(queue: QueueOp[], op: QueueOp): QueueOp[] {
  const { id, clientId } = opIdentity(op);
  if (op.kind === "delete") {
    return capQueue([...queue.filter(o => !opMatchesScheme(o, id, clientId)), op]);
  }
  if (op.kind === "patch") {
    if (queue.some(o => o.kind === "delete" && opMatchesScheme(o, id, clientId))) return queue;
    const upsertIdx = queue.findIndex(o => o.kind === "upsert" && opMatchesScheme(o, id, clientId));
    if (upsertIdx >= 0) {
      const next = [...queue];
      const existing = next[upsertIdx] as Extract<QueueOp, { kind: "upsert" }>;
      next[upsertIdx] = {
        ...existing,
        at: op.at,
        scheme: { ...existing.scheme, ...op.patch, savedAt: Math.max(existing.scheme.savedAt, op.at) },
      };
      return next;
    }
    const patchIdx = queue.findIndex(o => o.kind === "patch" && opMatchesScheme(o, id, clientId));
    if (patchIdx >= 0) {
      const next = [...queue];
      const existing = next[patchIdx] as Extract<QueueOp, { kind: "patch" }>;
      next[patchIdx] = { ...existing, at: op.at, patch: { ...existing.patch, ...op.patch }, fallback: op.fallback };
      return next;
    }
    return capQueue([...queue, op]);
  }
  // upsert
  const kept = queue.filter(o => o.kind === "delete" || !opMatchesScheme(o, id, clientId));
  return capQueue([...kept, op]);
}

/** Rimuove dalla coda le operazioni sullo schema indicato (tutti i tipi o solo alcuni). */
export function removeOpsForScheme(
  queue: QueueOp[], id: string, clientId?: string | null,
  kinds?: QueueOp["kind"][]
): QueueOp[] {
  return queue.filter(o => !(opMatchesScheme(o, id, clientId) && (!kinds || kinds.includes(o.kind))));
}

/** Valida/normalizza la coda letta da storage (formati vecchi inclusi). */
export function sanitizeQueue(raw: unknown, now: number = Date.now()): QueueOp[] {
  if (!Array.isArray(raw)) return [];
  const ops: QueueOp[] = [];
  for (const item of raw as any[]) {
    if (!item || typeof item !== "object") continue;
    const opId = typeof item.opId === "string" && item.opId ? item.opId : `legacy_${ops.length}_${now}`;
    if (item.kind === "upsert" && item.scheme && typeof item.scheme.id === "string") {
      const scheme = normalizeScheme(item.scheme, now);
      ops.push({ kind: "upsert", opId, at: finiteOr(item.at, scheme.savedAt), scheme });
    } else if (item.kind === "patch" && typeof item.id === "string" && item.patch && item.fallback) {
      ops.push({
        kind: "patch", opId, at: finiteOr(item.at, now), id: item.id,
        clientId: item.clientId ?? null, patch: item.patch,
        fallback: normalizeScheme(item.fallback, now),
      });
    } else if (item.kind === "delete" && typeof item.id === "string") {
      // Delete legacy senza timestamp: non deve essere scartata come "vecchia".
      ops.push({ kind: "delete", opId, at: finiteOr(item.at, now), id: item.id, clientId: item.clientId ?? null });
    }
  }
  return capQueue(ops);
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
}

export function parseSavedAt(v: unknown, fallback: number): number {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
  if (typeof v === "string") {
    const parsed = Date.parse(v);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/** Normalizza uno schema letto da cache/coda: dimensioni sempre coerenti col tipo campo. */
export function normalizeScheme(raw: any, now: number = Date.now()): TacticalScheme {
  const fieldType: FieldType = ["full", "half", "threequarter"].includes(raw?.fieldType) ? raw.fieldType : "full";
  const fieldW = finiteOr(raw?.fieldW, 343);
  const fieldH = finiteOr(raw?.fieldH, fieldW * FIELD_RATIOS[fieldType]);
  const id = typeof raw?.id === "string" ? raw.id : `board_${now}`;
  return {
    id,
    clientId: raw?.clientId ?? (isServerSchemeId(id) ? null : id),
    name: typeof raw?.name === "string" ? raw.name : "Schema senza nome",
    formation: raw?.formation ?? "4-3-3",
    fieldType,
    favorite: !!raw?.favorite,
    category: raw?.category ?? undefined,
    notes: raw?.notes ?? undefined,
    players: Array.isArray(raw?.players) ? raw.players : [],
    lines: Array.isArray(raw?.lines) ? raw.lines : [],
    fieldTexts: Array.isArray(raw?.fieldTexts) ? raw.fieldTexts : [],
    fieldW,
    fieldH,
    savedAt: parseSavedAt(raw?.savedAt, now),
    pendingSync: raw?.pendingSync ? true : undefined,
    syncError: typeof raw?.syncError === "string" ? raw.syncError : undefined,
  };
}

/**
 * Scarta le operazioni in coda superate da una versione server più recente
 * (vedi modello conflitti in testa al file). Le patch non si scartano mai.
 */
export function pruneStaleOps(queue: QueueOp[], server: TacticalScheme[]): { queue: QueueOp[]; dropped: QueueOp[] } {
  const kept: QueueOp[] = [];
  const dropped: QueueOp[] = [];
  for (const op of queue) {
    const { id, clientId } = opIdentity(op);
    const serverVersion = server.find(s => schemeMatches(s, id, clientId));
    if (op.kind === "upsert" && serverVersion && serverVersion.savedAt > op.scheme.savedAt) {
      dropped.push(op);
    } else if (op.kind === "delete" && serverVersion && serverVersion.savedAt > op.at) {
      dropped.push(op);
    } else {
      kept.push(op);
    }
  }
  return { queue: kept, dropped };
}

/**
 * Lista da mostrare: base (server o cache) con sopra le modifiche offline
 * ancora in coda e le copie locali con errore di sync. Un delete in coda
 * nasconde lo schema anche se il server lo restituisce ancora; un upsert
 * in coda si vede anche se il server non lo conosce ancora.
 */
export function applyPendingOps(
  base: TacticalScheme[],
  queue: QueueOp[],
  cachedPending: TacticalScheme[] = []
): TacticalScheme[] {
  let list = [...base];
  const upsertIntoList = (scheme: TacticalScheme) => {
    const idx = list.findIndex(s => schemeMatches(s, scheme.id, scheme.clientId));
    if (idx >= 0) {
      // Versione in lista più recente e già sincronizzata: non coprirla con
      // una copia offline più vecchia.
      if (!list[idx].pendingSync && list[idx].savedAt > scheme.savedAt) return;
      list[idx] = scheme;
    } else {
      list.push(scheme);
    }
  };
  for (const cached of cachedPending) {
    if (cached.pendingSync || cached.syncError) upsertIntoList({ ...cached, pendingSync: true });
  }
  for (const op of queue) {
    if (op.kind === "upsert") {
      upsertIntoList({ ...op.scheme, pendingSync: true });
    } else if (op.kind === "patch") {
      const idx = list.findIndex(s => schemeMatches(s, op.id, op.clientId));
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...op.patch, savedAt: Math.max(list[idx].savedAt, op.at), pendingSync: true };
      } else {
        upsertIntoList({ ...op.fallback, ...op.patch, pendingSync: true });
      }
    } else {
      list = list.filter(s => !schemeMatches(s, op.id, op.clientId));
    }
  }
  return list.sort((a, b) => b.savedAt - a.savedAt);
}

/**
 * Errori per cui ha senso ritentare più tardi (rete, server giù, sessione o
 * abbonamento da sistemare). Validazione (400/422) e simili non si risolvono
 * da soli: l'operazione esce dalla coda e la copia locale resta con syncError.
 */
export function isRetryableSyncError(e: unknown): boolean {
  const status = (e as any)?.status;
  if (typeof status !== "number") return true; // rete/timeout senza status HTTP
  return status === 0 || status === 401 || status === 403 || status === 408 || status === 429 || status >= 500;
}

export function syncErrorStatus(e: unknown): number | null {
  const status = (e as any)?.status;
  return typeof status === "number" ? status : null;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
