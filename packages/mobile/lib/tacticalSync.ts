/**
 * Sincronizzazione schemi tattici con il server.
 *
 * Comportamento offline (documentato): gli schemi vivono sul server (fonte di
 * verità) e in una cache locale. Se un salvataggio fallisce per rete, l'operazione
 * viene messa in coda in locale (AsyncStorage) e ritentata al prossimo caricamento
 * della Libreria Schemi o del Campo Tattico ("save-on-reconnect" best effort).
 * Al primo caricamento, gli schemi storici solo-locali vengono migrati sul server
 * (import con clientId = id locale, così la migrazione è idempotente).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getEmail } from "./authStore";
import {
  getTacticalSchemes, createTacticalScheme, updateTacticalScheme,
  deleteTacticalScheme, importTacticalSchemes,
} from "./db/queries";

export type FieldType = "full" | "half" | "threequarter";

export interface SchemePlayer { id: number; x: number; y: number; label: string; color: string; team: string }
export interface SchemeLine { id: number; x1: number; y1: number; x2: number; y2: number; type: "arrow" | "line" }
export interface SchemeText { id: number; x: number; y: number; text: string }

export interface TacticalScheme {
  id: string;            // id server (o id locale se non ancora sincronizzato)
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
}

function userKey(): string {
  const email = getEmail();
  return email ? email.replace(/[^a-zA-Z0-9]/g, "_") : "anon";
}
const localKey = () => `tactical_boards_v1_${userKey()}`;
const migratedKey = () => `tactical_migrated_v2_${userKey()}`;
const queueKey = () => `tactical_sync_queue_v1_${userKey()}`;

const FH_RATIO: Record<FieldType, number> = { full: 1.55, half: 0.85, threequarter: 1.18 };

function legacyDims(board: any): { fieldW: number; fieldH: number } {
  // Gli schemi storici non salvavano le dimensioni: stima dalle coordinate massime
  // con fallback al riferimento 343px (schermo 375 - margini) usato dalla vecchia libreria.
  const ft: FieldType = board?.fieldType ?? "full";
  let maxX = 0, maxY = 0;
  for (const p of board?.players ?? []) { maxX = Math.max(maxX, p.x ?? 0); maxY = Math.max(maxY, p.y ?? 0); }
  const fieldW = Math.max(343, Math.ceil(maxX * 1.05));
  const fieldH = Math.max(Math.round(fieldW * FH_RATIO[ft]), Math.ceil(maxY * 1.05));
  return { fieldW, fieldH };
}

export function serverToScheme(sc: any): TacticalScheme {
  const data = sc?.data ?? {};
  const dims = data.fieldW && data.fieldH ? { fieldW: data.fieldW, fieldH: data.fieldH } : legacyDims({ ...data, fieldType: sc.fieldType });
  return {
    id: sc.id,
    clientId: sc.clientId ?? null,
    name: sc.name,
    formation: sc.formation ?? "4-3-3",
    fieldType: (sc.fieldType ?? "full") as FieldType,
    favorite: !!sc.favorite,
    category: sc.category ?? undefined,
    notes: data.notes ?? undefined,
    players: data.players ?? [],
    lines: data.lines ?? [],
    fieldTexts: data.fieldTexts ?? [],
    fieldW: dims.fieldW,
    fieldH: dims.fieldH,
    savedAt: sc.updatedAt ?? sc.createdAt ?? Date.now(),
  };
}

function schemeToPayload(sch: TacticalScheme) {
  return {
    name: sch.name,
    formation: sch.formation,
    fieldType: sch.fieldType,
    favorite: !!sch.favorite,
    category: sch.category ?? null,
    clientId: sch.clientId ?? sch.id,
    data: {
      players: sch.players, lines: sch.lines, fieldTexts: sch.fieldTexts,
      notes: sch.notes ?? null,
      fieldW: sch.fieldW, fieldH: sch.fieldH,
    },
  };
}

async function loadLocalBoards(): Promise<any[]> {
  try {
    const raw = await AsyncStorage.getItem(localKey());
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

async function cacheSchemes(schemes: TacticalScheme[]) {
  try {
    await AsyncStorage.setItem(localKey(), JSON.stringify(schemes.map(sch => ({
      id: sch.id, name: sch.name, formation: sch.formation, fieldType: sch.fieldType,
      players: sch.players, lines: sch.lines, fieldTexts: sch.fieldTexts,
      favorite: !!sch.favorite, category: sch.category, notes: sch.notes, savedAt: sch.savedAt,
    }))));
  } catch {}
}

type QueueOp =
  | { kind: "upsert"; scheme: TacticalScheme }
  | { kind: "delete"; id: string };

async function loadQueue(): Promise<QueueOp[]> {
  try {
    const raw = await AsyncStorage.getItem(queueKey());
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}
async function saveQueue(q: QueueOp[]) {
  try { await AsyncStorage.setItem(queueKey(), JSON.stringify(q)); } catch {}
}
async function enqueue(op: QueueOp) {
  const q = await loadQueue();
  q.push(op);
  await saveQueue(q.slice(-50));
}

/** Ritenta le operazioni in coda (chiamata a ogni caricamento schemi). */
export async function flushSyncQueue(): Promise<void> {
  const q = await loadQueue();
  if (q.length === 0) return;
  const remaining: QueueOp[] = [];
  for (const op of q) {
    try {
      if (op.kind === "delete") await deleteTacticalScheme(op.id);
      else await upsertSchemeRemote(op.scheme);
    } catch { remaining.push(op); }
  }
  await saveQueue(remaining);
}

async function upsertSchemeRemote(sch: TacticalScheme): Promise<TacticalScheme> {
  const payload = schemeToPayload(sch);
  // Se l'id è già un id server (UUID), aggiorna; altrimenti crea (dedupe via clientId).
  const isServerId = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(sch.id);
  const saved = isServerId
    ? await updateTacticalScheme(sch.id, payload)
    : await createTacticalScheme(payload);
  return serverToScheme(saved);
}

/** Salva uno schema: server subito se online, altrimenti coda locale + cache. */
export async function saveScheme(sch: TacticalScheme): Promise<TacticalScheme> {
  try {
    const saved = await upsertSchemeRemote(sch);
    const current = await loadSchemesFromCacheOnly();
    const next = [saved, ...current.filter(x => x.id !== saved.id && x.id !== sch.id)];
    await cacheSchemes(next);
    return saved;
  } catch {
    await enqueue({ kind: "upsert", scheme: sch });
    const current = await loadSchemesFromCacheOnly();
    const pending = { ...sch, pendingSync: true };
    await cacheSchemes([pending, ...current.filter(x => x.id !== sch.id)]);
    return pending;
  }
}

export async function deleteScheme(id: string): Promise<void> {
  const current = await loadSchemesFromCacheOnly();
  await cacheSchemes(current.filter(x => x.id !== id));
  try { await deleteTacticalScheme(id); } catch { await enqueue({ kind: "delete", id }); }
}

async function loadSchemesFromCacheOnly(): Promise<TacticalScheme[]> {
  const boards = await loadLocalBoards();
  return boards.map(b => {
    const dims = legacyDims(b);
    return {
      id: b.id, clientId: b.id, name: b.name, formation: b.formation ?? "4-3-3",
      fieldType: (b.fieldType ?? "full") as FieldType, favorite: !!b.favorite,
      category: b.category, notes: b.notes, players: b.players ?? [], lines: b.lines ?? [],
      fieldTexts: b.fieldTexts ?? [], fieldW: b.fieldW ?? dims.fieldW, fieldH: b.fieldH ?? dims.fieldH,
      savedAt: b.savedAt ?? Date.now(),
    } as TacticalScheme;
  });
}

/**
 * Carica gli schemi: prima migra gli schemi solo-locali (una volta), poi scarica
 * dal server e aggiorna la cache. Se il server non risponde, usa la cache locale.
 */
export async function loadSchemes(): Promise<TacticalScheme[]> {
  try {
    await flushSyncQueue();
    const migrated = await AsyncStorage.getItem(migratedKey());
    if (!migrated) {
      const local = await loadLocalBoards();
      if (local.length > 0) {
        await importTacticalSchemes(local.map(b => {
          const dims = legacyDims(b);
          return {
            clientId: b.id, name: b.name, formation: b.formation ?? "4-3-3",
            fieldType: b.fieldType ?? "full", favorite: !!b.favorite, category: b.category ?? null,
            data: { players: b.players ?? [], lines: b.lines ?? [], fieldTexts: b.fieldTexts ?? [], fieldW: dims.fieldW, fieldH: dims.fieldH },
          };
        }));
      }
      await AsyncStorage.setItem(migratedKey(), "1");
    }
    const server = await getTacticalSchemes();
    const schemes = (server as any[]).map(serverToScheme);
    await cacheSchemes(schemes);
    return schemes;
  } catch {
    return loadSchemesFromCacheOnly();
  }
}
