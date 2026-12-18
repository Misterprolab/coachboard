/**
 * Web implementation — uses the remote Turso API with JWT auth.
 * Replaces the old localStorage-backed store.
 */
import { apiGet, apiPost, apiPut, apiPatch, apiDelete } from "../authStore";

// ─── PROFILE (synced to server per-user) ─────────────────────────────────────
type Profile = { id: number; name: string; teamName: string; logoUrl?: string | null; createdAt: number };

export async function getProfile(): Promise<Profile | null> {
  try {
    const data = await apiGet("/profile");
    if (!data) return null;
    return { id: 1, name: data.name ?? "", teamName: data.teamName ?? "", logoUrl: data.logoUrl ?? null, createdAt: 0 };
  } catch { return null; }
}
export async function upsertProfile(data: { name: string; teamName: string; logoUrl?: string | null }) {
  await apiPut("/profile", data);
  return { id: 1, ...data, createdAt: 0 };
}

// ─── PLAYERS ─────────────────────────────────────────────────────────────────
export async function getPlayers() {
  return apiGet("/players");
}
export async function getPlayer(id: string) {
  const players = await getPlayers();
  return players.find((p: any) => p.id === id) ?? null;
}
export async function createPlayer(data: any) {
  return apiPost("/players", data);
}
export async function updatePlayer(id: string, data: any) {
  await apiPut(`/players/${id}`, data);
  return { id, ...data };
}
export async function deletePlayer(id: string) {
  await apiDelete(`/players/${id}`);
}
// Inversione nome/cognome: un giocatore (ids con un elemento) o tutta la rosa.
export async function swapPlayerNames(playerIds?: string[], mode: 'toggle' | 'reinterpret' = 'toggle') {
  return apiPost("/players/swap-names", playerIds ? { playerIds, mode } : { all: true, mode });
}

// ─── EXERCISES ───────────────────────────────────────────────────────────────
export async function getExercises() {
  return apiGet("/exercises");
}
export async function getExercise(id: string) {
  const exercises = await getExercises();
  return exercises.find((e: any) => e.id === id) ?? null;
}
export async function createExercise(data: any) {
  return apiPost("/exercises", data);
}
export async function updateExercise(id: string, data: any) {
  return apiPut(`/exercises/${id}`, data);
}
export async function deleteExercise(id: string) {
  await apiDelete(`/exercises/${id}`);
}
export async function setExerciseFavorite(id: string, favorite: boolean) {
  return apiPost(`/exercises/${id}/favorite`, { favorite });
}
export async function duplicateExercise(id: string) {
  return apiPost(`/exercises/${id}/duplicate`, {});
}

// ─── SESSIONS ────────────────────────────────────────────────────────────────
export async function getSessions() {
  return apiGet("/sessions");
}
export async function getSession(id: string) {
  const sessions = await getSessions();
  return sessions.find((s: any) => s.id === id) ?? null;
}
export async function getSessionWithExercises(id: string) {
  return apiGet(`/sessions/${id}`);
}
export async function createSession(data: any) {
  return apiPost("/sessions", data);
}
export async function updateSession(id: string, data: any) {
  return apiPut(`/sessions/${id}`, data);
}
export async function deleteSession(id: string) {
  await apiDelete(`/sessions/${id}`);
}
export async function addExerciseToSession(sessionId: string, exerciseId: string, order: number, opts?: { customDuration?: number | null; notes?: string | null }) {
  return apiPost(`/sessions/${sessionId}/exercises`, {
    exerciseId,
    order,
    customDuration: opts?.customDuration ?? null,
    notes: opts?.notes ?? null,
  });
}
export async function removeExerciseFromSession(sessionId: string, exerciseId: string) {
  await apiDelete(`/sessions/${sessionId}/exercises/${exerciseId}`);
}
export async function setSessionExercises(sessionId: string, exercises: { exerciseId: string; customDuration?: number | null; notes?: string | null }[]) {
  return apiPut(`/sessions/${sessionId}/exercises`, { exercises });
}
export async function duplicateSession(sessionId: string, opts?: { date?: string; title?: string }) {
  return apiPost(`/sessions/${sessionId}/duplicate`, opts ?? {});
}

// ─── MATCHES ─────────────────────────────────────────────────────────────────
export async function getMatches() {
  return apiGet("/matches");
}
export async function getMatch(id: string) {
  return apiGet(`/matches/${id}`);
}
export async function createMatch(data: any) {
  return apiPost("/matches", data);
}
export async function updateMatch(id: string, data: any) {
  await apiPut(`/matches/${id}`, data);
}
export async function updateMatchSubstitutions(matchId: string, substitutions: any[]) {
  await apiPut(`/matches/${matchId}/substitutions`, { substitutions });
}
export async function updateMatchCards(matchId: string, cards: any[]) {
  await apiPut(`/matches/${matchId}/cards`, { cards });
}
export async function updateMatchRatings(matchId: string, ratings: { playerId: string; rating: number | null }[]) {
  await apiPut(`/matches/${matchId}/ratings`, { ratings });
}
export async function deleteMatch(id: string) {
  await apiDelete(`/matches/${id}`);
}

// ─── CONVOCATIONS ─────────────────────────────────────────────────────────────
export async function setConvocations(matchId: string, playerIds: { playerId: string; jerseyNumber?: number | null }[]) {
  // Salvataggio leggero: timeout breve, nessun retry a catena. Se la rete
  // resta appesa, l'app si sblocca in pochi secondi e l'utente puo riprovare
  // con Salva; la selezione locale non viene mai toccata.
  await apiPut(`/matches/${matchId}/convocations`, {
    playerIds: playerIds.map(p => p.playerId),
    jerseyNumbers: Object.fromEntries(playerIds.map(p => [p.playerId, p.jerseyNumber?.toString() ?? ""])),
  }, { timeoutMs: 8000, maxAttempts: 1, confirmSession: false });
}
export async function addConvocation(matchId: string, playerId: string, jerseyNumber?: number | null) {
  // Get current convocations and add this one
  const match = await getMatch(matchId);
  const existing = (match?.convocations ?? []).map((c: any) => ({ playerId: c.playerId, jerseyNumber: c.jerseyNumber }));
  if (existing.some((c: any) => c.playerId === playerId)) return;
  existing.push({ playerId, jerseyNumber: jerseyNumber ?? null });
  await setConvocations(matchId, existing);
}
export async function removeConvocation(matchId: string, playerId: string) {
  const match = await getMatch(matchId);
  const existing = (match?.convocations ?? [])
    .filter((c: any) => c.playerId !== playerId)
    .map((c: any) => ({ playerId: c.playerId, jerseyNumber: c.jerseyNumber }));
  await setConvocations(matchId, existing);
}

// ─── LINEUP ───────────────────────────────────────────────────────────────────
export async function setLineup(matchId: string, entries: any[]) {
  await apiPut(`/matches/${matchId}/lineup`, { players: entries });
}
// Partial update: only touches the fields provided per player, never clobbers
// columns owned by another section (e.g. specialist toggles vs. position/number edits).
export async function patchLineup(matchId: string, entries: any[]) {
  await apiPatch(`/matches/${matchId}/lineup`, { players: entries });
}
// Structural changes (add/remove a starter) — isolated so they never touch other players' rows.
export async function addLineupPlayer(matchId: string, playerId: string, data: { positionRole?: string | null; roleManual?: boolean; jerseyNumber?: number | null }) {
  return apiPost(`/matches/${matchId}/lineup/${playerId}`, data);
}
export async function removeLineupPlayer(matchId: string, playerId: string) {
  await apiDelete(`/matches/${matchId}/lineup/${playerId}`);
}
export async function updateLineupPlayer(lineupId: string, data: any) {
  return apiPut(`/lineup/${lineupId}`, data);
}

// ─── GOALS ───────────────────────────────────────────────────────────────────
export async function addGoal(matchId: string, data: any) {
  const match = await getMatch(matchId);
  const existing = match?.goals ?? [];
  const newGoal = { ...data, id: Math.random().toString(36).slice(2) };
  existing.push(newGoal);
  await apiPut(`/matches/${matchId}/goals`, {
    goals: existing.map((g: any) => ({
      playerId: g.playerId ?? null,
      assistPlayerId: g.assistPlayerId ?? null,
      minute: g.minute ?? null,
      type: g.type ?? "goal",
      notes: g.notes ?? null,
    })),
    goalsFor: match?.goalsFor ?? null,
    goalsAgainst: match?.goalsAgainst ?? null,
  });
  return newGoal.id;
}
export async function removeGoal(goalId: string) {
  return apiDelete(`/goals/${goalId}`);
}

// ─── REPLACE ALL GOALS (atomic) ──────────────────────────────────────────────
export async function replaceGoals(
  matchId: string,
  goals: { playerId: string | null; assistPlayerId?: string | null; minute: number | null; type: string; notes: string | null }[],
  goalsFor: number | null,
  goalsAgainst: number | null
) {
  return apiPut(`/matches/${matchId}/goals`, {
    goals,
    goalsFor,
    goalsAgainst,
  });
}

// ─── PLAYER STATS ─────────────────────────────────────────────────────────────
export async function computePlayerStats(playerId: string) {
  return apiGet(`/players/${playerId}/stats`);
}
export async function getTopScorers() {
  return apiGet("/stats/top-scorers");
}

// ─── SCHEMI TATTICI (server-side) ─────────────────────────────────────────────
export async function getTacticalSchemes() {
  return apiGet("/tactical-schemes");
}
export async function createTacticalScheme(data: any) {
  return apiPost("/tactical-schemes", data);
}
export async function updateTacticalScheme(id: string, data: any) {
  return apiPut(`/tactical-schemes/${id}`, data);
}
export async function deleteTacticalScheme(id: string) {
  await apiDelete(`/tactical-schemes/${id}`);
}
export async function importTacticalSchemes(schemes: any[]) {
  return apiPost("/tactical-schemes/import", { schemes });
}

// ─── SEASON RESET ─────────────────────────────────────────────────────────────
export async function resetSeason() {
  return apiDelete("/season");
}

// ─── FASE 3: COPIA PARTITA / COMANDI / PRESENZE / IMPORT ROSA ────────────────
export async function getPreviousMatchCandidate(matchId: string) {
  return apiGet(`/matches/${matchId}/previous-candidate`);
}
export async function copyFromPreviousMatch(matchId: string, fromMatchId?: string) {
  return apiPost(`/matches/${matchId}/copy-from-previous`, fromMatchId ? { fromMatchId } : {});
}
export async function getComandi(matchId: string) {
  return apiGet(`/matches/${matchId}/comandi`);
}
export async function saveComandi(matchId: string, data: { assignments: Record<string, string[]>; rowNotes: Record<string, string>; matchNotes: string | null }) {
  return apiPut(`/matches/${matchId}/comandi`, data);
}
// ─── STRUTTURA COMANDI PERSONALIZZABILE ─────────────────────────────────────
export async function getComandiStructure() {
  return apiGet(`/comandi-structure`);
}
export async function saveComandiStructure(structure: { key: string; title: string; rows: { key: string; label: string }[] }[]) {
  return apiPut(`/comandi-structure`, { structure });
}
export async function resetComandiStructure() {
  return apiPost(`/comandi-structure/reset`, {});
}
export async function getSessionAttendance(sessionId: string) {
  return apiGet(`/sessions/${sessionId}/attendance`);
}
export async function saveSessionAttendance(sessionId: string, entries: { playerId: string; status: string | null }[]) {
  return apiPut(`/sessions/${sessionId}/attendance`, { entries });
}
export async function getAttendanceStats() {
  return apiGet("/stats/attendance");
}
export async function previewRosterImport(text: string) {
  return apiPost("/players/import/preview", { text });
}
export async function importRosterPlayers(rows: { name: string; number: number | null; role: string }[]) {
  return apiPost("/players/import", { rows });
}
