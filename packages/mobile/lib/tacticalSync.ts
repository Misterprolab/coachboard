/**
 * Sincronizzazione schemi tattici con il server.
 *
 * Comportamento offline: ogni modifica (salvataggio, rinomina, preferito,
 * cancellazione) viene prima scritta in locale — cache schemi + coda
 * operazioni in AsyncStorage, per-utente — e poi tentata sul server
 * ("write-ahead": se l'app si chiude a metà, l'operazione resta in coda e
 * viene ritentata, le operazioni sono idempotenti lato server grazie a
 * clientId/404). La coda si ritenta a ogni caricamento della Libreria
 * Schemi, all'apertura del Campo Tattico, al ritorno del focus e quando il
 * browser segnala il ritorno della rete ("online").
 *
 * La lista mostrata è sempre server + modifiche offline ancora in coda
 * (applyPendingOps): uno schema cancellato offline non risorge se il delete
 * non è ancora arrivato al server, e uno creato offline non sparisce se il
 * server risponde ma l'upsert è ancora in coda. Conflitti e coalescing sono
 * documentati in tacticalSyncLogic.ts.
 *
 * Tutte le operazioni sono serializzate e legate all'utente che le ha
 * avviate (owner): se sullo stesso device cambia account a metà operazione,
 * cache e coda restano quelle del proprietario e nessuna operazione in coda
 * di un utente viene eseguita con la sessione di un altro.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getEmail } from "./authStore";
import {
  getTacticalSchemes, createTacticalScheme, updateTacticalScheme,
  deleteTacticalScheme, importTacticalSchemes,
} from "./db/queries";
import { FIELD_RATIOS } from "./tacticalGeometry";
import {
  applyPendingOps, chunk, coalesceQueue, isRetryableSyncError, isServerSchemeId,
  normalizeScheme, parseSavedAt, pruneStaleOps, removeOpsForScheme, sanitizeQueue,
  schemeMatches, syncErrorStatus,
  type FieldType, type QueueOp, type SchemeMetaPatch, type TacticalScheme,
} from "./tacticalSyncLogic";

export type { FieldType, SchemeLine, SchemeMetaPatch, SchemePlayer, SchemeText, TacticalScheme } from "./tacticalSyncLogic";

function userKey(): string {
  const email = getEmail();
  return email ? email.replace(/[^a-zA-Z0-9]/g, "_") : "anon";
}
const localKey = (owner: string) => `tactical_boards_v1_${owner}`;
const migratedKey = (owner: string) => `tactical_migrated_v2_${owner}`;
const queueKey = (owner: string) => `tactical_sync_queue_v1_${owner}`;

// Serializza save/delete/patch/flush/load: niente read-modify-write
// concorrenti su cache e coda (es. doppio tap su preferito, flush che
// sovrascrive un'operazione accodata nel frattempo).
let opChain: Promise<unknown> = Promise.resolve();
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = opChain.then(fn, fn);
  opChain = run.catch(() => {});
  return run;
}

let opCounter = 0;
function newOpId(): string {
  return `op_${Date.now()}_${++opCounter}_${Math.random().toString(36).slice(2, 8)}`;
}

function legacyDims(board: any): { fieldW: number; fieldH: number } {
  // Gli schemi storici non salvavano le dimensioni: stima dalle coordinate
  // massime con fallback al riferimento 343px della vecchia libreria.
  const ft: FieldType = board?.fieldType ?? "full";
  let maxX = 0, maxY = 0;
  for (const p of board?.players ?? []) { maxX = Math.max(maxX, p.x ?? 0); maxY = Math.max(maxY, p.y ?? 0); }
  for (const l of board?.lines ?? []) { maxX = Math.max(maxX, l.x1 ?? 0, l.x2 ?? 0); maxY = Math.max(maxY, l.y1 ?? 0, l.y2 ?? 0); }
  const fieldW = Math.max(343, Math.ceil(maxX * 1.05));
  const fieldH = Math.max(Math.round(fieldW * FIELD_RATIOS[ft]), Math.ceil(maxY * 1.05));
  return { fieldW, fieldH };
}

export function serverToScheme(sc: any): TacticalScheme {
  const data = sc?.data ?? {};
  const dims = data.fieldW > 0 && data.fieldH > 0
    ? { fieldW: data.fieldW, fieldH: data.fieldH }
    : legacyDims({ ...data, fieldType: sc?.fieldType });
  return normalizeScheme({
    id: sc?.id,
    clientId: sc?.clientId ?? null,
    name: sc?.name,
    formation: sc?.formation ?? "4-3-3",
    fieldType: sc?.fieldType ?? "full",
    favorite: !!sc?.favorite,
    category: sc?.category ?? undefined,
    notes: data.notes ?? undefined,
    players: data.players ?? [],
    lines: data.lines ?? [],
    fieldTexts: data.fieldTexts ?? [],
    fieldW: dims.fieldW,
    fieldH: dims.fieldH,
    savedAt: parseSavedAt(sc?.updatedAt ?? sc?.createdAt, Date.now()),
  });
}

function schemeToPayload(sch: TacticalScheme) {
  return {
    name: sch.name,
    formation: sch.formation,
    fieldType: sch.fieldType,
    favorite: !!sch.favorite,
    category: sch.category ?? null,
    // Mai l'UUID server come clientId: romperebbe il dedupe della creazione.
    clientId: sch.clientId ?? (isServerSchemeId(sch.id) ? null : sch.id),
    data: {
      players: sch.players, lines: sch.lines, fieldTexts: sch.fieldTexts,
      notes: sch.notes ?? null,
      fieldW: sch.fieldW, fieldH: sch.fieldH,
    },
  };
}

// ─── Storage (sempre scoped all'owner catturato a inizio operazione) ────────

async function loadCache(owner: string): Promise<TacticalScheme[]> {
  try {
    const raw = await AsyncStorage.getItem(localKey(owner));
    const boards = raw ? JSON.parse(raw) : [];
    return Array.isArray(boards) ? boards.map(b => normalizeScheme(b)) : [];
  } catch { return []; }
}

async function saveCache(owner: string, schemes: TacticalScheme[]) {
  try {
    // Persiste TUTTO, inclusi fieldW/fieldH/clientId/pendingSync: prima la
    // cache li perdeva e al reload offline geometria e badge si rompevano.
    await AsyncStorage.setItem(localKey(owner), JSON.stringify(schemes));
  } catch {}
}

async function loadQueue(owner: string): Promise<QueueOp[]> {
  try {
    const raw = await AsyncStorage.getItem(queueKey(owner));
    return sanitizeQueue(raw ? JSON.parse(raw) : []);
  } catch { return []; }
}

async function saveQueue(owner: string, q: QueueOp[]) {
  try { await AsyncStorage.setItem(queueKey(owner), JSON.stringify(q)); } catch {}
}

async function updateCache(owner: string, mutate: (list: TacticalScheme[]) => TacticalScheme[]) {
  await saveCache(owner, mutate(await loadCache(owner)));
}

function replaceInList(list: TacticalScheme[], scheme: TacticalScheme): TacticalScheme[] {
  const idx = list.findIndex(s => schemeMatches(s, scheme.id, scheme.clientId));
  if (idx >= 0) {
    const next = [...list];
    next[idx] = scheme;
    return next;
  }
  return [scheme, ...list];
}

// ─── Chiamate server ─────────────────────────────────────────────────────────

function assertOwner(owner: string) {
  if (userKey() !== owner) {
    const err: any = new Error("Utente cambiato durante la sincronizzazione");
    err.status = 0; // ritentabile: resta in coda per il proprietario
    throw err;
  }
}

function assertSaved(saved: any): TacticalScheme {
  if (!saved?.id) {
    // Es. stub nativo senza server: tratta come offline, la copia locale resta.
    const err: any = new Error("Risposta server senza id schema");
    err.status = 0;
    throw err;
  }
  return serverToScheme(saved);
}

async function upsertSchemeRemote(sch: TacticalScheme, owner: string): Promise<TacticalScheme> {
  assertOwner(owner);
  const payload = schemeToPayload(sch);
  if (!isServerSchemeId(sch.id)) {
    return assertSaved(await createTacticalScheme(payload));
  }
  try {
    return assertSaved(await updateTacticalScheme(sch.id, payload));
  } catch (e) {
    if (syncErrorStatus(e) !== 404) throw e;
    // Schema cancellato sul server (altro dispositivo) ma modificato qui:
    // ricrearlo è meglio che perdere il lavoro; si può sempre ricancellare.
    // clientId = vecchio id: un retry dopo risposta persa non duplica.
    assertOwner(owner);
    return assertSaved(await createTacticalScheme({ ...payload, clientId: payload.clientId ?? sch.id }));
  }
}

async function patchSchemeRemote(id: string, patch: SchemeMetaPatch, owner: string): Promise<TacticalScheme> {
  assertOwner(owner);
  // PUT parziale: rinomina/preferito non sovrascrivono pedine/frecce.
  return assertSaved(await updateTacticalScheme(id, patch));
}

async function deleteSchemeRemote(id: string, clientId: string | null | undefined, owner: string): Promise<void> {
  assertOwner(owner);
  let serverId = id;
  if (!isServerSchemeId(id)) {
    // Id locale: lo schema potrebbe essere già stato creato sul server da un
    // flush precedente (clientId = id locale). Risolvilo, altrimenti il
    // delete in coda fallirebbe per sempre con 404 e lo schema risorgerebbe.
    const server: any[] = await getTacticalSchemes();
    const found = (Array.isArray(server) ? server : []).find((s: any) => s?.clientId === (clientId ?? id));
    if (!found?.id) return; // mai arrivato sul server: niente da cancellare
    serverId = found.id;
  }
  assertOwner(owner);
  try {
    await deleteTacticalScheme(serverId);
  } catch (e) {
    if (syncErrorStatus(e) === 404) return; // già cancellato: obiettivo raggiunto
    throw e;
  }
}

// ─── Flush coda ──────────────────────────────────────────────────────────────

interface FlushResult {
  saved: TacticalScheme[];
  deleted: { id: string; clientId?: string | null }[];
  remaining: QueueOp[];
}

async function flushInternal(owner: string): Promise<FlushResult> {
  const queue = await loadQueue(owner);
  const result: FlushResult = { saved: [], deleted: [], remaining: [] };
  if (queue.length === 0) return result;

  for (let i = 0; i < queue.length; i++) {
    const op = queue[i];
    if (userKey() !== owner) {
      // Account cambiato: le operazioni restano in coda per il proprietario,
      // non vengono eseguite con la sessione del nuovo utente.
      result.remaining.push(...queue.slice(i));
      break;
    }
    try {
      if (op.kind === "delete") {
        await deleteSchemeRemote(op.id, op.clientId, owner);
        result.deleted.push({ id: op.id, clientId: op.clientId });
      } else if (op.kind === "upsert") {
        result.saved.push(await upsertSchemeRemote(op.scheme, owner));
      } else {
        try {
          result.saved.push(await patchSchemeRemote(op.id, op.patch, owner));
        } catch (e) {
          if (syncErrorStatus(e) !== 404) throw e;
          result.saved.push(await upsertSchemeRemote({ ...op.fallback, ...op.patch }, owner));
        }
      }
    } catch (e) {
      if (isRetryableSyncError(e)) {
        // Rete/server/auth non a posto: fermati, riproverà il prossimo
        // trigger. Tentare anche le altre operazioni allungherebbe solo
        // l'attesa (ogni chiamata ha già i suoi retry).
        result.remaining.push(...queue.slice(i));
        break;
      }
      // Errore definitivo (validazione): operazione fuori dalla coda, la
      // copia locale resta in cache con syncError (vedi sotto).
      const failedScheme = op.kind === "upsert" ? op.scheme : op.kind === "patch" ? { ...op.fallback, ...op.patch } : null;
      if (failedScheme) {
        await updateCache(owner, list => replaceInList(list, {
          ...failedScheme, pendingSync: true,
          syncError: (e as any)?.message ?? "Sincronizzazione non riuscita",
        }));
      }
    }
  }

  await saveQueue(owner, result.remaining);
  if (result.saved.length > 0 || result.deleted.length > 0) {
    await updateCache(owner, list => {
      let next = list;
      for (const saved of result.saved) next = replaceInList(next, saved);
      for (const del of result.deleted) next = next.filter(s => !schemeMatches(s, del.id, del.clientId));
      return next;
    });
  }
  return result;
}

/** Ritenta le operazioni in coda (focus libreria/campo, ritorno rete). */
export function flushSyncQueue(): Promise<void> {
  const owner = userKey();
  return serialized(async () => { await flushInternal(owner); });
}

// ─── Salvataggio / rinomina / preferito / cancellazione ─────────────────────

/** Salva uno schema: write-ahead in coda+cache, poi server subito se possibile. */
export function saveScheme(sch: TacticalScheme): Promise<TacticalScheme> {
  const owner = userKey();
  return serialized(async () => {
    const scheme: TacticalScheme = { ...sch, savedAt: Date.now(), pendingSync: undefined, syncError: undefined };
    const op: QueueOp = { kind: "upsert", opId: newOpId(), at: scheme.savedAt, scheme };
    await saveQueue(owner, coalesceQueue(await loadQueue(owner), op));
    await updateCache(owner, list => replaceInList(list, { ...scheme, pendingSync: true }));
    try {
      const saved = await upsertSchemeRemote(scheme, owner);
      await saveQueue(owner, removeOpsForScheme(await loadQueue(owner), scheme.id, scheme.clientId));
      await updateCache(owner, list => replaceInList(list, saved));
      return saved;
    } catch (e) {
      if (isRetryableSyncError(e)) return { ...scheme, pendingSync: true };
      await saveQueue(owner, removeOpsForScheme(await loadQueue(owner), scheme.id, scheme.clientId, ["upsert", "patch"]));
      const failed = { ...scheme, pendingSync: true, syncError: (e as any)?.message ?? "Salvataggio non riuscito" };
      await updateCache(owner, list => replaceInList(list, failed));
      return failed;
    }
  });
}

/**
 * Rinomina / preferito senza toccare il contenuto: patch parziale sul server
 * (o fusa nell'upsert già in coda se lo schema è in attesa di sync).
 */
export function updateSchemeMeta(sch: TacticalScheme, patch: SchemeMetaPatch): Promise<TacticalScheme> {
  if (!isServerSchemeId(sch.id)) {
    // Schema solo locale/in attesa: il salvataggio completo lo sincronizza
    // (o lo rimette in coda già aggiornato).
    return saveScheme({ ...sch, ...patch });
  }
  const owner = userKey();
  return serialized(async () => {
    const updated: TacticalScheme = { ...sch, ...patch, savedAt: Date.now(), syncError: undefined };
    const queueBefore = await loadQueue(owner);
    const hasQueuedUpsert = queueBefore.some(o => o.kind === "upsert" && schemeMatches(o.scheme, sch.id, sch.clientId));
    const op: QueueOp = {
      kind: "patch", opId: newOpId(), at: updated.savedAt,
      id: sch.id, clientId: sch.clientId ?? null, patch, fallback: updated,
    };
    await saveQueue(owner, coalesceQueue(queueBefore, op));
    await updateCache(owner, list => replaceInList(list, { ...updated, pendingSync: true }));

    if (hasQueuedUpsert) {
      // La patch è già fusa nell'upsert in coda: prova a sincronizzare tutto.
      const flushed = await flushInternal(owner);
      return flushed.saved.find(s => schemeMatches(s, sch.id, sch.clientId)) ?? { ...updated, pendingSync: true };
    }
    try {
      const saved = await patchSchemeRemote(sch.id, patch, owner).catch(async (e) => {
        if (syncErrorStatus(e) !== 404) throw e;
        return upsertSchemeRemote(updated, owner); // cancellato sul server: ricrea
      });
      await saveQueue(owner, removeOpsForScheme(await loadQueue(owner), sch.id, sch.clientId, ["patch"]));
      await updateCache(owner, list => replaceInList(list, saved));
      return saved;
    } catch (e) {
      if (isRetryableSyncError(e)) return { ...updated, pendingSync: true };
      await saveQueue(owner, removeOpsForScheme(await loadQueue(owner), sch.id, sch.clientId, ["patch"]));
      const reverted = { ...sch, pendingSync: true, syncError: (e as any)?.message ?? "Modifica non salvata" };
      await updateCache(owner, list => replaceInList(list, reverted));
      return reverted;
    }
  });
}

export interface DeleteSchemeResult { pending: boolean; syncError?: string }

/** Cancella uno schema: subito da cache/lista, sul server appena possibile. */
export function deleteScheme(id: string, clientId?: string | null): Promise<DeleteSchemeResult> {
  const owner = userKey();
  return serialized(async () => {
    const op: QueueOp = { kind: "delete", opId: newOpId(), at: Date.now(), id, clientId: clientId ?? null };
    await saveQueue(owner, coalesceQueue(await loadQueue(owner), op));
    await updateCache(owner, list => list.filter(s => !schemeMatches(s, id, clientId)));
    try {
      await deleteSchemeRemote(id, clientId, owner);
      await saveQueue(owner, removeOpsForScheme(await loadQueue(owner), id, clientId, ["delete"]));
      return { pending: false };
    } catch (e) {
      if (isRetryableSyncError(e)) return { pending: true };
      // Rifiuto definitivo: togli il delete dalla coda; al prossimo
      // caricamento lo schema ricompare (sul server esiste ancora) e
      // l'utente può riprovare, invece di un delete in coda per sempre.
      await saveQueue(owner, removeOpsForScheme(await loadQueue(owner), id, clientId, ["delete"]));
      return { pending: false, syncError: (e as any)?.message ?? "Cancellazione non riuscita" };
    }
  });
}

// ─── Caricamento ─────────────────────────────────────────────────────────────

/**
 * Carica gli schemi: scarica dal server, migra gli storici solo-locali,
 * scarta le operazioni in coda superate, ritenta la coda e restituisce
 * server + modifiche offline ancora pendenti. Se il server non risponde,
 * restituisce cache + coda (mai una lista vuota che nasconde il lavoro).
 */
export function loadSchemes(): Promise<TacticalScheme[]> {
  const owner = userKey();
  return serialized(async () => {
    const cache = await loadCache(owner);
    const queue = await loadQueue(owner);

    let server: TacticalScheme[];
    try {
      assertOwner(owner);
      const raw = await getTacticalSchemes();
      if (!Array.isArray(raw)) throw Object.assign(new Error("Risposta server non valida"), { status: 0 });
      server = raw.map(serverToScheme);
    } catch {
      const merged = applyPendingOps(cache, queue);
      await saveCache(owner, merged);
      return merged;
    }

    // Migrazione una tantum degli schemi storici solo-locali: solo id locali
    // (mai copie cache di schemi server, che duplicherebbero), non quelli con
    // operazioni già in coda (li sincronizza il flush) né cancellati offline.
    try {
      const migrated = await AsyncStorage.getItem(migratedKey(owner));
      if (!migrated) {
        const importable = cache.filter(s =>
          !isServerSchemeId(s.id) &&
          s.name.trim().length > 0 &&
          !server.some(sv => schemeMatches(sv, s.id, s.clientId)) &&
          !queue.some(o => o.kind !== "delete" && schemeMatches(
            o.kind === "upsert" ? o.scheme : { id: o.id, clientId: o.clientId }, s.id, s.clientId)) &&
          !queue.some(o => o.kind === "delete" && schemeMatches({ id: o.id, clientId: o.clientId }, s.id, s.clientId))
        );
        for (const batch of chunk(importable, 100)) { // limite API import
          assertOwner(owner);
          await importTacticalSchemes(batch.map(s => ({
            clientId: s.clientId ?? s.id, name: s.name, formation: s.formation,
            fieldType: s.fieldType, favorite: !!s.favorite, category: s.category ?? null,
            data: {
              players: s.players, lines: s.lines, fieldTexts: s.fieldTexts,
              notes: s.notes ?? null, fieldW: s.fieldW, fieldH: s.fieldH,
            },
          })));
        }
        await AsyncStorage.setItem(migratedKey(owner), "1");
        if (importable.length > 0) {
          const raw = await getTacticalSchemes();
          if (Array.isArray(raw)) server = raw.map(serverToScheme);
        }
      }
    } catch {
      // Migrazione rimandata al prossimo caricamento: la lista server+pending
      // resta comunque utilizzabile.
    }

    const pruned = pruneStaleOps(await loadQueue(owner), server);
    if (pruned.dropped.length > 0) await saveQueue(owner, pruned.queue);

    const flushed = await flushInternal(owner);
    let base = server;
    for (const saved of flushed.saved) base = replaceInList(base, saved);
    for (const del of flushed.deleted) base = base.filter(s => !schemeMatches(s, del.id, del.clientId));

    const merged = applyPendingOps(base, flushed.remaining, cache);
    await saveCache(owner, merged);
    return merged;
  });
}
