/**
 * Test permanenti dell'API CoachBoard (bun test).
 *
 * Come eseguirli: dalla radice del repo `bun run test`
 * (oppure in packages/web: `bun test tests/`).
 *
 * I test usano un database SQLite temporaneo in /tmp: nessun dato reale
 * viene toccato. Coprono: autenticazione, ruoli e guardie admin/superadmin,
 * ciclo di vita dei codici invito, partite con eventi, reset password
 * provvisoria assistito da admin, scadenza abbonamenti.
 */
import { describe, test, expect, beforeAll } from "bun:test";
import { createClient } from "@libsql/client";
import { randomUUID } from "crypto";
import { SignJWT } from "jose";

// ─── Ambiente di test (prima di importare l'app) ─────────────────────────────
const dbPath = `/tmp/coachboard-test-${randomUUID()}.db`;
process.env.DATABASE_URL = `file:${dbPath}`;
process.env.DATABASE_AUTH_TOKEN = "";
process.env.JWT_SECRET = "test-secret-coachboard";
process.env.JWT_SECRET_PREVIOUS = "test-secret-previous";
process.env.ADMIN_EMAILS = "super@test.it,admin@test.it";

const SCHEMA_SQL = `
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  plain_password TEXT, must_change_password INTEGER DEFAULT 0, token_version INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'coach', blocked INTEGER DEFAULT 0,
  name TEXT, team_name TEXT, logo_url TEXT, created_at INTEGER NOT NULL,
  subscription_status TEXT NOT NULL DEFAULT 'trial', subscription_expiry INTEGER
);
CREATE TABLE invite_codes (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL,
  used_by TEXT REFERENCES users(id), used_at INTEGER, created_at INTEGER NOT NULL
);
CREATE TABLE players (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL DEFAULT 'system-admin', name TEXT NOT NULL,
  number INTEGER, role TEXT NOT NULL, sub_role TEXT, secondary_role TEXT,
  secondary_sub_role TEXT, date_of_birth TEXT, foot TEXT, photo_url TEXT,
  notes TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE exercises (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL DEFAULT 'system-admin', name TEXT NOT NULL,
  name_en TEXT, category TEXT NOT NULL, description TEXT NOT NULL, description_en TEXT,
  duration INTEGER NOT NULL, players INTEGER, intensity TEXT NOT NULL, materials TEXT,
  primary_objective TEXT, secondary_objectives TEXT, is_custom INTEGER DEFAULT 0,
  diagram_image TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL DEFAULT 'system-admin', title TEXT NOT NULL,
  date TEXT NOT NULL, duration INTEGER, notes TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE session_exercises (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  exercise_id TEXT NOT NULL REFERENCES exercises(id), "order" INTEGER NOT NULL,
  custom_duration INTEGER, notes TEXT
);
CREATE TABLE matches (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL DEFAULT 'system-admin', opponent TEXT NOT NULL,
  date TEXT NOT NULL, time TEXT, venue TEXT, home_away TEXT NOT NULL DEFAULT 'home',
  competition TEXT, formation TEXT, notes TEXT, meeting_time TEXT, meeting_place TEXT,
  goals_for INTEGER, goals_against INTEGER, substitutions TEXT, cards TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE match_convocations (
  id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  jersey_number INTEGER, rating REAL
);
CREATE TABLE match_lineup (
  id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  position_role TEXT, jersey_number INTEGER, is_captain INTEGER DEFAULT 0,
  is_vice_captain INTEGER DEFAULT 0, is_freekick_taker INTEGER DEFAULT 0,
  is_corner_taker INTEGER DEFAULT 0, is_penalty_taker INTEGER DEFAULT 0,
  is_wall_player INTEGER DEFAULT 0, wall_order INTEGER, corner_order INTEGER,
  freekick_order INTEGER, penalty_order INTEGER, pos_x REAL, pos_y REAL,
  "order" INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE match_goals (
  id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id TEXT REFERENCES players(id) ON DELETE SET NULL, minute INTEGER,
  type TEXT NOT NULL DEFAULT 'goal', notes TEXT
);
`;

let app: any;
beforeAll(async () => {
  const client = createClient({ url: `file:${dbPath}` });
  await client.executeMultiple(SCHEMA_SQL);
  app = (await import("../src/api/index")).default;
});

// ─── Helper ───────────────────────────────────────────────────────────────────
async function req(method: string, path: string, body?: any, token?: string) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

const SUPER = { email: "super@test.it", password: "super-password-1" };
const ADMIN = { email: "admin@test.it", password: "admin-password-1" };
const COACH = { email: "coach@test.it", password: "coach-password-1" };

let superToken = "", adminToken = "", coachToken = "";
let superId = "", adminId = "", coachId = "";
let inviteCodes: string[] = [];

describe("autenticazione e registrazione", () => {
  test("bootstrap genera il primo codice invito", async () => {
    const r = await req("POST", "/auth/bootstrap", {});
    expect(r.status).toBe(201);
    expect(typeof r.data.code).toBe("string");
    inviteCodes.push(r.data.code);
  });

  test("il superadmin si registra con ruolo superadmin", async () => {
    const r = await req("POST", "/auth/register", { ...SUPER, inviteCode: inviteCodes[0] });
    expect(r.status).toBe(201);
    expect(r.data.role).toBe("superadmin");
    superToken = r.data.token;
  });

  test("bootstrap non è più disponibile dopo il primo utente", async () => {
    const r = await req("POST", "/auth/bootstrap", {});
    expect(r.status).toBe(403);
  });

  test("login e /auth/me del superadmin", async () => {
    const login = await req("POST", "/auth/login", SUPER);
    expect(login.status).toBe(200);
    expect(login.data.role).toBe("superadmin");
    superToken = login.data.token;
    const me = await req("GET", "/auth/me", undefined, superToken);
    expect(me.status).toBe(200);
    expect(me.data.email).toBe(SUPER.email);
    superId = me.data.id;
  });

  test("login con password sbagliata → 401", async () => {
    const r = await req("POST", "/auth/login", { email: SUPER.email, password: "sbagliata-123" });
    expect(r.status).toBe(401);
  });

  test("token non valido → 401; richiesta malformata → 400", async () => {
    const bad = await req("GET", "/auth/me", undefined, "token-finto");
    expect(bad.status).toBe(401);
    expect(bad.data.code).toBe("SESSION_INVALID");
    expect(bad.headers.get("cache-control")).toBe("no-store");
    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{json rotto",
    });
    expect(res.status).toBe(400);
  });
});

describe("codici invito e registrazioni", () => {
  test("il superadmin genera codici invito", async () => {
    const r = await req("POST", "/admin/invite-codes", { count: 4 }, superToken);
    expect(r.status).toBe(201);
    expect(r.data.codes.length).toBe(4);
    inviteCodes.push(...r.data.codes);
  });

  test("admin e coach si registrano con i codici", async () => {
    const a = await req("POST", "/auth/register", { ...ADMIN, inviteCode: inviteCodes[1] });
    expect(a.status).toBe(201);
    expect(a.data.role).toBe("coach"); // email staff non verificata: niente admin automatico
    const promoted = await req("POST", "/admin/users/promote", { email: ADMIN.email }, superToken);
    expect(promoted.status).toBe(200);
    const adminLogin = await req("POST", "/auth/login", ADMIN);
    adminToken = adminLogin.data.token;
    const c = await req("POST", "/auth/register", { ...COACH, inviteCode: inviteCodes[2] });
    expect(c.status).toBe(201);
    expect(c.data.role).toBe("coach");
    coachToken = c.data.token;
    const meA = await req("GET", "/auth/me", undefined, adminToken);
    adminId = meA.data.id;
    const meC = await req("GET", "/auth/me", undefined, coachToken);
    coachId = meC.data.id;
    expect(meC.data.subscriptionStatus).toBe("trial");
  });

  test("registrazione con username invece di email → messaggio chiaro", async () => {
    const r = await req("POST", "/auth/register", { email: "solousername", password: "password-123", inviteCode: inviteCodes[3] });
    expect(r.status).toBe(400);
    expect(r.data.error).toContain("email valida");
  });

  test("un codice già usato non è riutilizzabile", async () => {
    const r = await req("POST", "/auth/register", { email: "altro@test.it", password: "password-123", inviteCode: inviteCodes[2] });
    expect(r.status).toBe(400);
  });

  test("revoca: codice libero ok, codice usato no", async () => {
    const list = await req("GET", "/admin/invite-codes", undefined, superToken);
    const free = list.data.find((i: any) => i.code === inviteCodes[3]);
    const used = list.data.find((i: any) => i.code === inviteCodes[2]);
    const ok = await req("DELETE", `/admin/invite-codes/${free.id}`, undefined, superToken);
    expect(ok.status).toBe(200);
    const no = await req("DELETE", `/admin/invite-codes/${used.id}`, undefined, superToken);
    expect(no.status).toBe(400);
  });
});

describe("guardie di ruolo", () => {
  test("il coach non accede alle API admin", async () => {
    expect((await req("GET", "/admin/users", undefined, coachToken)).status).toBe(403);
    expect((await req("POST", "/admin/invite-codes", { count: 1 }, coachToken)).status).toBe(403);
  });

  test("l'admin non può toccare il superadmin", async () => {
    expect((await req("PUT", `/admin/users/${superId}/subscription`, { extendMonths: 12 }, adminToken)).status).toBe(403);
    expect((await req("PUT", `/admin/users/${superId}/block`, { blocked: true }, adminToken)).status).toBe(403);
    expect((await req("POST", `/admin/users/${superId}/reset-password`, {}, adminToken)).status).toBe(403);
  });

  test("l'admin non gestisce ruoli né promozioni", async () => {
    expect((await req("PUT", `/admin/users/${coachId}/role`, { role: "admin" }, adminToken)).status).toBe(403);
    expect((await req("POST", "/admin/users/promote", { email: COACH.email }, adminToken)).status).toBe(403);
    expect((await req("DELETE", `/admin/users/${superId}`, undefined, adminToken)).status).toBe(403);
  });

  test("il superadmin non può declassare o eliminare se stesso", async () => {
    expect((await req("PUT", `/admin/users/${superId}/role`, { role: "coach" }, superToken)).status).toBe(400);
    expect((await req("DELETE", `/admin/users/${superId}`, undefined, superToken)).status).toBe(400);
    expect((await req("PUT", `/admin/users/${superId}/block`, { blocked: true }, superToken)).status).toBe(400);
  });

  test("l'admin gestisce i coach: blocco e sblocco", async () => {
    expect((await req("PUT", `/admin/users/${coachId}/block`, { blocked: true }, adminToken)).status).toBe(200);
    const blockedLogin = await req("POST", "/auth/login", COACH);
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.data.code).toBe("ACCOUNT_BLOCKED");
    const blockedMe = await req("GET", "/auth/me", undefined, coachToken);
    expect(blockedMe.status).toBe(403);
    expect(blockedMe.data.code).toBe("ACCOUNT_BLOCKED");
    expect((await req("PUT", `/admin/users/${coachId}/block`, { blocked: false }, adminToken)).status).toBe(200);
    const login = await req("POST", "/auth/login", COACH);
    expect(login.status).toBe(200);
    coachToken = login.data.token;
  });
});

describe("reset password provvisoria (assistito da admin)", () => {
  let tempPassword = "";

  test("l'admin genera la password provvisoria per il coach", async () => {
    const r = await req("POST", `/admin/users/${coachId}/reset-password`, {}, adminToken);
    expect(r.status).toBe(200);
    expect(r.data.temporaryPassword.length).toBe(12);
    tempPassword = r.data.temporaryPassword;
  });

  test("la vecchia password smette di funzionare, la provvisoria entra con cambio obbligatorio", async () => {
    expect((await req("POST", "/auth/login", COACH)).status).toBe(401);
    const login = await req("POST", "/auth/login", { email: COACH.email, password: tempPassword });
    expect(login.status).toBe(200);
    expect(login.data.mustChangePassword).toBe(true);
    coachToken = login.data.token;
  });

  test("cambio password obbligatorio: poi la provvisoria non vale più", async () => {
    const change = await req("POST", "/auth/change-password", { currentPassword: tempPassword, newPassword: "nuova-password-9" }, coachToken);
    expect(change.status).toBe(200);
    expect(change.data.mustChangePassword).toBe(false);
    expect((await req("POST", "/auth/login", { email: COACH.email, password: tempPassword })).status).toBe(401);
    const login = await req("POST", "/auth/login", { email: COACH.email, password: "nuova-password-9" });
    expect(login.status).toBe(200);
    expect(login.data.mustChangePassword).toBe(false);
    coachToken = login.data.token;
    COACH.password = "nuova-password-9";
  });

  test("nessuno resetta la propria password dal pannello", async () => {
    expect((await req("POST", `/admin/users/${adminId}/reset-password`, {}, adminToken)).status).toBe(400);
  });

  test("il superadmin può resettare un admin", async () => {
    const r = await req("POST", `/admin/users/${adminId}/reset-password`, {}, superToken);
    expect(r.status).toBe(200);
    const login = await req("POST", "/auth/login", { email: ADMIN.email, password: r.data.temporaryPassword });
    expect(login.status).toBe(200);
    expect(login.data.mustChangePassword).toBe(true);
    // Ripristina la password dell'admin per i test successivi
    const change = await req("POST", "/auth/change-password", { currentPassword: r.data.temporaryPassword, newPassword: ADMIN.password }, login.data.token);
    expect(change.status).toBe(200);
    const relogin = await req("POST", "/auth/login", ADMIN);
    adminToken = relogin.data.token;
  });
});

describe("email ufficiale Resend e recupero password", () => {
  const sentEmails: any[] = [];
  const originalFetch = globalThis.fetch;
  let emailCoachToken = "";
  const EMAIL_COACH = { email: "email-coach@test.it", password: "prima-password-1" };

  function installResendMock(status = 200) {
    process.env.RESEND_API_KEY = "re_test_mock_non_reale";
    globalThis.fetch = (async (url: any, init: any) => {
      expect(String(url)).toBe("https://api.resend.com/emails");
      const body = JSON.parse(String(init?.body ?? "{}"));
      sentEmails.push({ body, headers: init?.headers ?? {} });
      return new Response(JSON.stringify(status === 200 ? { id: `email-test-${sentEmails.length}` } : { message: "mock error" }), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    }) as any;
  }

  test("diagnostica email solo staff e senza chiave", async () => {
    installResendMock();
    expect((await req("GET", "/admin/email-diagnostic", undefined, coachToken)).status).toBe(403);
    const r = await req("GET", "/admin/email-diagnostic", undefined, superToken);
    expect(r.status).toBe(200);
    expect(r.data.configured).toBe(true);
    expect(r.data.provider).toBe("resend");
    expect(r.data.fromDomain).toBe("misterprolab.it");
    expect(JSON.stringify(r.data)).not.toContain("re_test_mock_non_reale");
  });

  test("registrazione manda benvenuto ufficiale e resta valida", async () => {
    const codes = await req("POST", "/admin/invite-codes", { count: 2 }, superToken);
    expect(codes.status).toBe(201);
    const before = sentEmails.length;
    const r = await req("POST", "/auth/register", { ...EMAIL_COACH, inviteCode: codes.data.codes[0] });
    expect(r.status).toBe(201);
    emailCoachToken = r.data.token;
    // Il benvenuto parte senza bloccare la risposta di registrazione.
    for (let i = 0; i < 50 && sentEmails.length < before + 1; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(sentEmails.length).toBe(before + 1);
    const welcome = sentEmails.at(-1);
    expect(welcome.body.from).toContain("coachboard@misterprolab.it");
    expect(welcome.body.to).toEqual([EMAIL_COACH.email]);
    expect(welcome.body.subject).toContain("Benvenuto in CoachBoard");
    expect(welcome.body.text).toContain("prova gratuita di 15 giorni");
    expect(welcome.headers["Idempotency-Key"]).toContain("coachboard-welcome-");
    expect(welcome.body.text).toContain("Ricevi questa email perché hai creato un account CoachBoard");
    expect(welcome.body.html).toContain("misterprolab.it");
    expect(welcome.body.headers["X-Auto-Response-Suppress"]).toBe("All");
    expect(welcome.body.tags).toEqual([{ name: "category", value: "welcome" }]);
    // Salva il secondo codice per il test di guasto email.
    inviteCodes.push(codes.data.codes[1]);
  });

  test("forgot-password è generica per email ignota e manda link singolo a quella nota", async () => {
    const before = sentEmails.length;
    const unknown = await req("POST", "/auth/forgot-password", { email: "nessuno@test.it" });
    expect(unknown.status).toBe(200);
    expect(unknown.data.message).toContain("Se esiste un account");
    expect(sentEmails.length).toBe(before);

    const known = await req("POST", "/auth/forgot-password", { email: EMAIL_COACH.email });
    expect(known.status).toBe(200);
    expect(known.data.message).toBe(unknown.data.message);
    expect(sentEmails.length).toBe(before + 1);
    const reset = sentEmails.at(-1);
    expect(reset.body.subject).toContain("Reimposta la password");
    expect(reset.body.text).toContain("https://app.misterprolab.it/reset-password?token=");
    expect(reset.body.text).toContain("60 minuti");
  });

  test("reset con token email: vecchia password fuori, nuova dentro, link non riusabile", async () => {
    const text = sentEmails.at(-1).body.text as string;
    const token = decodeURIComponent(text.match(/token=([^\s]+)/)?.[1] ?? "");
    expect(token.length).toBeGreaterThan(30);
    expect((await req("POST", "/auth/reset-password", { token: "token-finto", newPassword: "seconda-password-2" })).status).toBe(400);
    expect((await req("POST", "/auth/reset-password", { token, newPassword: "corta" })).status).toBe(400);
    const before = sentEmails.length;
    const reset = await req("POST", "/auth/reset-password", { token, newPassword: "seconda-password-2" });
    expect(reset.status).toBe(200);
    expect(sentEmails.length).toBe(before + 1);
    expect(sentEmails.at(-1).body.subject).toContain("Password CoachBoard aggiornata");
    expect((await req("POST", "/auth/login", EMAIL_COACH)).status).toBe(401);
    const login = await req("POST", "/auth/login", { email: EMAIL_COACH.email, password: "seconda-password-2" });
    expect(login.status).toBe(200);
    emailCoachToken = login.data.token;
    expect((await req("POST", "/auth/reset-password", { token, newPassword: "terza-password-3" })).status).toBe(400);
  });

  test("una nuova richiesta invalida il link precedente", async () => {
    await req("POST", "/auth/forgot-password", { email: EMAIL_COACH.email });
    const firstText = sentEmails.at(-1).body.text as string;
    const firstToken = decodeURIComponent(firstText.match(/token=([^\s]+)/)?.[1] ?? "");
    await req("POST", "/auth/forgot-password", { email: EMAIL_COACH.email });
    const secondText = sentEmails.at(-1).body.text as string;
    const secondToken = decodeURIComponent(secondText.match(/token=([^\s]+)/)?.[1] ?? "");
    expect(secondToken).not.toBe(firstToken);
    expect((await req("POST", "/auth/reset-password", { token: firstToken, newPassword: "terza-password-3" })).status).toBe(400);
    expect((await req("POST", "/auth/reset-password", { token: secondToken, newPassword: "terza-password-3" })).status).toBe(200);
    expect((await req("POST", "/auth/login", { email: EMAIL_COACH.email, password: "terza-password-3" })).status).toBe(200);
  });

  test("se Resend fallisce la registrazione riesce lo stesso", async () => {
    installResendMock(500);
    const code = inviteCodes.at(-1);
    const r = await req("POST", "/auth/register", {
      email: "email-guasto@test.it",
      password: "password-guasto-1",
      inviteCode: code,
    });
    expect(r.status).toBe(201);
    expect(r.data.role).toBe("coach");
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  });
});

describe("aggiunta email ai vecchi account username", () => {
  const sentEmails: any[] = [];
  const originalFetch = globalThis.fetch;
  const LEGACY = { username: "vecchio-mister", password: "vecchia-password-1", email: "vecchio-mister@test.it" };
  const legacyExpiry = Date.now() + 300 * 24 * 60 * 60 * 1000;
  let legacyToken = "";

  function installResendMock() {
    process.env.RESEND_API_KEY = "re_test_mock_non_reale";
    globalThis.fetch = (async (url: any, init: any) => {
      expect(String(url)).toBe("https://api.resend.com/emails");
      const body = JSON.parse(String(init?.body ?? "{}"));
      sentEmails.push({ body, headers: init?.headers ?? {} });
      return new Response(JSON.stringify({ id: `email-legacy-${sentEmails.length}` }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as any;
  }

  test("account username con dati e licenza: login segnala email mancante", async () => {
    installResendMock();
    const client = createClient({ url: `file:${dbPath}` });
    const hash = await Bun.password.hash(LEGACY.password);
    // Come i vecchi account veri: username nel campo email, username NULL.
    await client.execute({
      sql: `INSERT INTO users (id, email, username, password_hash, role, blocked, created_at, subscription_status, subscription_expiry)
            VALUES (?, ?, NULL, ?, 'coach', 0, ?, 'active', ?)`,
      args: ["legacy-user-1", LEGACY.username, hash, Date.now(), legacyExpiry],
    });
    await client.execute({
      sql: `INSERT INTO players (id, user_id, name, role, created_at) VALUES (?, ?, ?, ?, ?)`,
      args: ["legacy-player-1", "legacy-user-1", "Giocatore Storico", "centrocampista", Date.now()],
    });
    const login = await req("POST", "/auth/login", { email: LEGACY.username, password: LEGACY.password });
    expect(login.status).toBe(200);
    expect(login.data.hasEmail).toBe(false);
    expect(login.data.username).toBe(LEGACY.username);
    legacyToken = login.data.token;
    const me = await req("GET", "/auth/me", undefined, legacyToken);
    expect(me.data.id).toBe("legacy-user-1");
    expect(me.data.hasEmail).toBe(false);
    expect(me.data.pendingEmail).toBeNull();
    expect(me.data.subscriptionExpiry).toBe(legacyExpiry);
  });

  test("richiesta verifica: password attuale obbligatoria, email occupata rifiutata", async () => {
    const before = sentEmails.length;
    const wrong = await req("POST", "/auth/email/request", { email: LEGACY.email, currentPassword: "sbagliata-123" }, legacyToken);
    expect(wrong.status).toBe(401);
    expect(wrong.data.code).toBe("WRONG_PASSWORD");
    const taken = await req("POST", "/auth/email/request", { email: COACH.email, currentPassword: LEGACY.password }, legacyToken);
    expect(taken.status).toBe(409);
    const invalid = await req("POST", "/auth/email/request", { email: "non-una-email", currentPassword: LEGACY.password }, legacyToken);
    expect(invalid.status).toBe(400);
    expect(sentEmails.length).toBe(before);
  });

  test("link di verifica: prima della conferma l'email non è ancora un accesso", async () => {
    const r = await req("POST", "/auth/email/request", { email: LEGACY.email, currentPassword: LEGACY.password }, legacyToken);
    expect(r.status).toBe(200);
    expect(r.data.pendingEmail).toBe(LEGACY.email);
    const verify = sentEmails.at(-1);
    expect(verify.body.to).toEqual([LEGACY.email]);
    expect(verify.body.subject).toContain("Verifica l'email");
    expect(verify.body.text).toContain("https://app.misterprolab.it/verify-email?token=");
    expect(verify.body.text).toContain(LEGACY.username);
    expect(verify.body.tags).toEqual([{ name: "category", value: "email_verification" }]);
    const me = await req("GET", "/auth/me", undefined, legacyToken);
    expect(me.data.hasEmail).toBe(false);
    expect(me.data.pendingEmail).toBe(LEGACY.email);
    expect((await req("POST", "/auth/login", { email: LEGACY.email, password: LEGACY.password })).status).toBe(401);
  });

  test("conferma: stesso account, dati e licenza intatti, login email e username", async () => {
    const text = sentEmails.at(-1).body.text as string;
    const token = decodeURIComponent(text.match(/token=([^\s]+)/)?.[1] ?? "");
    expect(token.length).toBeGreaterThan(30);
    expect((await req("POST", "/auth/email/confirm", { token: "token-finto" })).status).toBe(400);
    const before = sentEmails.length;
    const confirm = await req("POST", "/auth/email/confirm", { token });
    expect(confirm.status).toBe(200);
    expect(confirm.data.email).toBe(LEGACY.email);
    expect(confirm.data.username).toBe(LEGACY.username);
    expect(confirm.data.hasEmail).toBe(true);
    // Conferma via email in background.
    for (let i = 0; i < 50 && sentEmails.length < before + 1; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(sentEmails.at(-1).body.subject).toContain("Email CoachBoard collegata");
    // Link a uso singolo.
    expect((await req("POST", "/auth/email/confirm", { token })).status).toBe(400);

    for (const identifier of [LEGACY.email, LEGACY.username]) {
      const login = await req("POST", "/auth/login", { email: identifier, password: LEGACY.password });
      expect(login.status).toBe(200);
      expect(login.data.hasEmail).toBe(true);
      expect(login.data.username).toBe(LEGACY.username);
      const me = await req("GET", "/auth/me", undefined, login.data.token);
      expect(me.data.id).toBe("legacy-user-1");
      expect(me.data.email).toBe(LEGACY.email);
      expect(me.data.pendingEmail).toBeNull();
      expect(me.data.subscriptionExpiry).toBe(legacyExpiry);
      legacyToken = login.data.token;
    }
    const players = await req("GET", "/players", undefined, legacyToken);
    expect(players.status).toBe(200);
    expect(JSON.stringify(players.data)).toContain("Giocatore Storico");
  });

  test("dopo la verifica il recupero password via email funziona", async () => {
    const before = sentEmails.length;
    const forgot = await req("POST", "/auth/forgot-password", { email: LEGACY.email });
    expect(forgot.status).toBe(200);
    expect(sentEmails.length).toBe(before + 1);
    const text = sentEmails.at(-1).body.text as string;
    expect(text).toContain("https://app.misterprolab.it/reset-password?token=");
    const token = decodeURIComponent(text.match(/token=([^\s]+)/)?.[1] ?? "");
    expect((await req("POST", "/auth/reset-password", { token, newPassword: "nuova-password-9" })).status).toBe(200);
    expect((await req("POST", "/auth/login", { email: LEGACY.username, password: LEGACY.password })).status).toBe(401);
    expect((await req("POST", "/auth/login", { email: LEGACY.username, password: "nuova-password-9" })).status).toBe(200);
    expect((await req("POST", "/auth/login", { email: LEGACY.email, password: "nuova-password-9" })).status).toBe(200);
  });

  test("anche con licenza scaduta si può aggiungere l'email", async () => {
    const client = createClient({ url: `file:${dbPath}` });
    const hash = await Bun.password.hash("scaduta-password-1");
    await client.execute({
      sql: `INSERT INTO users (id, email, username, password_hash, role, blocked, created_at, subscription_status, subscription_expiry)
            VALUES (?, ?, NULL, ?, 'coach', 0, ?, 'expired', ?)`,
      args: ["legacy-expired-1", "scaduto-mister", hash, Date.now(), Date.now() - 1000],
    });
    const login = await req("POST", "/auth/login", { email: "scaduto-mister", password: "scaduta-password-1" });
    expect(login.status).toBe(200);
    expect(login.data.subscriptionExpired).toBe(true);
    const r = await req("POST", "/auth/email/request", { email: "scaduto-mister@test.it", currentPassword: "scaduta-password-1" }, login.data.token);
    expect(r.status).toBe(200);
    expect(r.data.pendingEmail).toBe("scaduto-mister@test.it");
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
  });
});

describe("abbonamenti e scadenza", () => {
  test("abbonamento scaduto: login segnala subscriptionExpired", async () => {
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const r = await req("PUT", `/admin/users/${coachId}/subscription`, { status: "trial", expiry: past }, superToken);
    expect(r.status).toBe(200);
    const login = await req("POST", "/auth/login", COACH);
    expect(login.status).toBe(200);
    expect(login.data.subscriptionExpired).toBe(true);
    expect(login.data.subscriptionStatus).toBe("expired");
  });

  test("estensione +12 mesi riattiva l'abbonamento", async () => {
    const r = await req("PUT", `/admin/users/${coachId}/subscription`, { extendMonths: 12 }, adminToken);
    expect(r.status).toBe(200);
    expect(r.data.subscriptionStatus).toBe("active");
    expect(r.data.subscriptionExpiry).toBeGreaterThan(Date.now() + 300 * 24 * 60 * 60 * 1000);
    const login = await req("POST", "/auth/login", COACH);
    expect(login.data.subscriptionExpired).toBe(false);
    coachToken = login.data.token;
  });
});

describe("partite ed eventi", () => {
  let playerId = "", matchId = "";

  test("creazione giocatore e partita (con ritrovo salvato)", async () => {
    const p = await req("POST", "/players", { name: "Mario Rossi", role: "attaccante", number: 9 }, coachToken);
    expect(p.status).toBe(201);
    playerId = p.data.id;
    const m = await req("POST", "/matches", {
      opponent: "Romagnano", date: "2026-12-12", time: "17:00", venue: "Deste",
      meetingTime: "15:45", meetingPlace: "Spogliatoi",
    }, coachToken);
    expect(m.status).toBe(201);
    matchId = m.data.id;
    const detail = await req("GET", `/matches/${matchId}`, undefined, coachToken);
    expect(detail.data.meetingTime).toBe("15:45");
    expect(detail.data.meetingPlace).toBe("Spogliatoi");
  });

  test("convocazioni, gol, cartellini, cambi e valutazioni", async () => {
    expect((await req("PUT", `/matches/${matchId}/convocations`, { playerIds: [playerId], jerseyNumbers: { [playerId]: "9" } }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${matchId}/goals`, { goals: [{ playerId, minute: 55, type: "goal" }], goalsAgainst: 1 }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${matchId}/cards`, { cards: [{ playerId, type: "yellow", minute: 70 }] }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${matchId}/substitutions`, { substitutions: [{ playerOutId: playerId, playerInId: playerId, minute: 80 }] }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${matchId}/ratings`, { ratings: [{ playerId, rating: 8 }] }, coachToken)).status).toBe(200);

    const detail = await req("GET", `/matches/${matchId}`, undefined, coachToken);
    expect(detail.status).toBe(200);
    expect(detail.data.goalsFor).toBe(1);
    expect(detail.data.goalsAgainst).toBe(1);
    expect(detail.data.goals.length).toBe(1);
    expect(detail.data.goals[0].player.name).toBe("Mario Rossi");
    expect(detail.data.cards.length).toBe(1);
    expect(detail.data.substitutions.length).toBe(1);
    expect(detail.data.convocations[0].rating).toBe(8);
  });

  test("aggiornamento ed eliminazione partita", async () => {
    expect((await req("PUT", `/matches/${matchId}`, { formation: "4-3-3" }, coachToken)).status).toBe(200);
    const detail = await req("GET", `/matches/${matchId}`, undefined, coachToken);
    expect(detail.data.formation).toBe("4-3-3");
    expect((await req("DELETE", `/matches/${matchId}`, undefined, coachToken)).status).toBe(200);
    expect((await req("GET", `/matches/${matchId}`, undefined, coachToken)).status).toBe(404);
  });

  test("le partite richiedono autenticazione", async () => {
    expect((await req("GET", "/matches")).status).toBe(401);
  });
});

// ─── Fase 1: sicurezza dati ───────────────────────────────────────────────────
let dsPlayerA = "", dsMatchId = "";

describe("sicurezza dati: libreria esercitazioni condivisa", () => {
  let sharedId = "", sharedId2 = "";

  test("setup: il seed è riservato allo staff e crea la libreria condivisa", async () => {
    expect((await req("POST", "/seed", {}, coachToken)).status).toBe(403);
    expect((await req("GET", "/seed-v2", undefined, coachToken)).status).toBe(403);
    const seed = await req("POST", "/seed", {}, superToken);
    expect(seed.status).toBe(200);
    const list = await req("GET", "/exercises", undefined, coachToken);
    const shared = list.data.filter((e: any) => e.isShared);
    expect(shared.length).toBeGreaterThan(10);
    sharedId = shared[0].id;
    sharedId2 = shared[1].id;
  });

  test("il coach non può eliminare né modificare un'esercitazione condivisa → 403", async () => {
    const del = await req("DELETE", `/exercises/${sharedId}`, undefined, coachToken);
    expect(del.status).toBe(403);
    expect(String(del.data.error)).toContain("libreria MisterProLab");
    expect((await req("PUT", `/exercises/${sharedId}`, { name: "Manomessa" }, coachToken)).status).toBe(403);
    const list = await req("GET", "/exercises", undefined, coachToken);
    expect(list.data.some((e: any) => e.id === sharedId)).toBe(true);
  });

  test("il coach crea, modifica ed elimina la propria esercitazione personalizzata", async () => {
    const created = await req("POST", "/exercises", {
      name: "Mio esercizio", category: "tecnica", description: "Descrizione",
      duration: 15, intensity: "media",
    }, coachToken);
    expect(created.status).toBe(201);
    expect(created.data.isShared).toBe(false);
    const upd = await req("PUT", `/exercises/${created.data.id}`, { duration: 20 }, coachToken);
    expect(upd.status).toBe(200);
    expect(upd.data.duration).toBe(20);
    expect((await req("DELETE", `/exercises/${created.data.id}`, undefined, coachToken)).status).toBe(200);
  });

  test("l'admin può modificare ed eliminare esercitazioni condivise", async () => {
    const upd = await req("PUT", `/exercises/${sharedId}`, { duration: 33 }, adminToken);
    expect(upd.status).toBe(200);
    expect(upd.data.duration).toBe(33);
    expect((await req("DELETE", `/exercises/${sharedId2}`, undefined, adminToken)).status).toBe(200);
  });

  test("modificare risorse inesistenti → 404, nessun falso successo", async () => {
    expect((await req("PUT", "/exercises/non-esiste", { name: "x" }, coachToken)).status).toBe(404);
    expect((await req("PUT", "/players/non-esiste", { name: "x" }, coachToken)).status).toBe(404);
    expect((await req("DELETE", "/sessions/non-esiste", undefined, coachToken)).status).toBe(404);
  });
});

describe("sicurezza dati: convocazioni, voti e validazione", () => {
  let pB = "";

  test("setup: partita con due convocati e un voto inserito", async () => {
    const a = await req("POST", "/players", { name: "Alfa", role: "difensore" }, coachToken);
    const b = await req("POST", "/players", { name: "Beta", role: "difensore" }, coachToken);
    dsPlayerA = a.data.id;
    pB = b.data.id;
    const m = await req("POST", "/matches", { opponent: "Test FC", date: "2026-12-20" }, coachToken);
    dsMatchId = m.data.id;
    expect((await req("PUT", `/matches/${dsMatchId}/convocations`,
      { playerIds: [dsPlayerA, pB], jerseyNumbers: { [dsPlayerA]: "4", [pB]: "5" } }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${dsMatchId}/ratings`,
      { ratings: [{ playerId: dsPlayerA, rating: 7.5 }] }, coachToken)).status).toBe(200);
  });

  test("risalvare le convocazioni preserva i voti e aggiorna i numeri di maglia", async () => {
    expect((await req("PUT", `/matches/${dsMatchId}/convocations`,
      { playerIds: [dsPlayerA], jerseyNumbers: { [dsPlayerA]: "6" } }, coachToken)).status).toBe(200);
    const d = await req("GET", `/matches/${dsMatchId}`, undefined, coachToken);
    expect(d.data.convocations.length).toBe(1);
    expect(d.data.convocations[0].playerId).toBe(dsPlayerA);
    expect(d.data.convocations[0].rating).toBe(7.5);
    expect(d.data.convocations[0].jerseyNumber).toBe(6);
  });

  test("numero di maglia duplicato → 400 e convocazioni precedenti intatte", async () => {
    const r = await req("PUT", `/matches/${dsMatchId}/convocations`,
      { playerIds: [dsPlayerA, pB], jerseyNumbers: { [dsPlayerA]: "6", [pB]: "6" } }, coachToken);
    expect(r.status).toBe(400);
    const d = await req("GET", `/matches/${dsMatchId}`, undefined, coachToken);
    expect(d.data.convocations.length).toBe(1);
    expect(d.data.convocations[0].rating).toBe(7.5);
  });

  test("validazione voti: 11 → 400, 7,3 → 400, non convocato → 400", async () => {
    expect((await req("PUT", `/matches/${dsMatchId}/ratings`,
      { ratings: [{ playerId: dsPlayerA, rating: 11 }] }, coachToken)).status).toBe(400);
    expect((await req("PUT", `/matches/${dsMatchId}/ratings`,
      { ratings: [{ playerId: dsPlayerA, rating: 7.3 }] }, coachToken)).status).toBe(400);
    expect((await req("PUT", `/matches/${dsMatchId}/ratings`,
      { ratings: [{ playerId: pB, rating: 7 }] }, coachToken)).status).toBe(400);
  });

  test("validazione gol: minuto 999 → 400, marcatore non convocato → 400, nessun gol salvato", async () => {
    expect((await req("PUT", `/matches/${dsMatchId}/goals`,
      { goals: [{ playerId: dsPlayerA, minute: 999, type: "goal" }] }, coachToken)).status).toBe(400);
    expect((await req("PUT", `/matches/${dsMatchId}/goals`,
      { goals: [{ playerId: pB, minute: 10, type: "goal" }] }, coachToken)).status).toBe(400);
    const d = await req("GET", `/matches/${dsMatchId}`, undefined, coachToken);
    expect(d.data.goals.length).toBe(0);
  });

  test("validazione formazione: 12 titolari → 400, titolare non convocato → 400", async () => {
    const ids = [dsPlayerA, pB];
    for (let i = 0; i < 10; i++) {
      const p = await req("POST", "/players", { name: `Extra ${i}`, role: "centrocampista" }, coachToken);
      ids.push(p.data.id);
    }
    expect((await req("PUT", `/matches/${dsMatchId}/convocations`, { playerIds: ids }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${dsMatchId}/lineup`,
      { players: ids.map((id) => ({ playerId: id })) }, coachToken)).status).toBe(400);
    expect((await req("PUT", `/matches/${dsMatchId}/lineup`,
      { players: ids.slice(0, 11).map((id) => ({ playerId: id })) }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${dsMatchId}/convocations`,
      { playerIds: ids.slice(0, 11) }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${dsMatchId}/lineup`,
      { players: [{ playerId: ids[11] }] }, coachToken)).status).toBe(400);
    // Il voto di Alfa è sopravvissuto a tutti i risalvataggi delle convocazioni
    const d = await req("GET", `/matches/${dsMatchId}`, undefined, coachToken);
    expect(d.data.convocations.find((cv: any) => cv.playerId === dsPlayerA).rating).toBe(7.5);
  });

  test("seduta con esercizio inesistente → 400 e nessuna seduta fantasma", async () => {
    const before = await req("GET", "/sessions", undefined, coachToken);
    const r = await req("POST", "/sessions",
      { title: "Fantasma", date: "2026-12-21", exercises: [{ exerciseId: "non-esiste" }] }, coachToken);
    expect(r.status).toBe(400);
    const after = await req("GET", "/sessions", undefined, coachToken);
    expect(after.data.length).toBe(before.data.length);
  });

  test("date invalide → 400", async () => {
    expect((await req("POST", "/matches", { opponent: "X", date: "2026-13-40" }, coachToken)).status).toBe(400);
    expect((await req("POST", "/sessions", { title: "X", date: "ieri" }, coachToken)).status).toBe(400);
  });
});

describe("sicurezza dati: proprietà e abbonamento lato server", () => {
  let coach2Token = "", coach2Id = "";

  test("setup: secondo coach registrato", async () => {
    const inv = await req("POST", "/admin/invite-codes", { count: 1 }, superToken);
    const r = await req("POST", "/auth/register",
      { email: "coach2@test.it", password: "coach2-password-1", inviteCode: inv.data.codes[0] });
    expect(r.status).toBe(201);
    coach2Token = r.data.token;
    const me = await req("GET", "/auth/me", undefined, coach2Token);
    coach2Id = me.data.id;
  });

  test("accesso incrociato ai dati altrui → 404 e dati del proprietario intatti", async () => {
    expect((await req("GET", `/matches/${dsMatchId}`, undefined, coach2Token)).status).toBe(404);
    expect((await req("PUT", `/players/${dsPlayerA}`, { name: "Rubato" }, coach2Token)).status).toBe(404);
    expect((await req("GET", `/players/${dsPlayerA}/stats`, undefined, coach2Token)).status).toBe(404);
    expect((await req("PUT", `/matches/${dsMatchId}/convocations`, { playerIds: [] }, coach2Token)).status).toBe(404);
    expect((await req("DELETE", `/matches/${dsMatchId}`, undefined, coach2Token)).status).toBe(404);
    const d = await req("GET", `/matches/${dsMatchId}`, undefined, coachToken);
    expect(d.status).toBe(200);
    expect(d.data.convocations.length).toBe(11);
  });

  test("abbonamento scaduto: scritture → 403, letture e /auth/me → 200", async () => {
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    expect((await req("PUT", `/admin/users/${coach2Id}/subscription`,
      { status: "expired", expiry: past }, adminToken)).status).toBe(200);
    const write = await req("POST", "/players", { name: "Bloccato", role: "attaccante" }, coach2Token);
    expect(write.status).toBe(403);
    expect(write.data.code).toBe("SUBSCRIPTION_EXPIRED");
    expect(String(write.data.error)).toContain("Abbonamento scaduto");
    expect((await req("GET", "/players", undefined, coach2Token)).status).toBe(200);
    const me = await req("GET", "/auth/me", undefined, coach2Token);
    expect(me.status).toBe(200);
    expect(me.data.subscriptionExpired).toBe(true);
    const login = await req("POST", "/auth/login", { email: "coach2@test.it", password: "coach2-password-1" });
    expect(login.status).toBe(200);
    // Riattivazione: le scritture tornano a funzionare
    expect((await req("PUT", `/admin/users/${coach2Id}/subscription`, { extendMonths: 12 }, adminToken)).status).toBe(200);
    expect((await req("POST", "/players", { name: "Sbloccato", role: "attaccante" }, coach2Token)).status).toBe(201);
  });

  test("stato expired con data futura: licenza attiva ovunque, mai falso scaduto", async () => {
    // Regressione 15/12/2026: data futura = licenza valida anche se lo stato
    // è rimasto 'expired' dopo un rinnovo. Login, /auth/me, admin e scritture
    // devono concordare: attivo.
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    expect((await req("PUT", `/admin/users/${coach2Id}/subscription`,
      { status: "expired", expiry: future }, adminToken)).status).toBe(200);
    const me = await req("GET", "/auth/me", undefined, coach2Token);
    expect(me.status).toBe(200);
    expect(me.data.subscriptionExpired).toBe(false);
    expect(me.data.subscriptionStatus).toBe("active");
    const login = await req("POST", "/auth/login", { email: "coach2@test.it", password: "coach2-password-1" });
    expect(login.status).toBe(200);
    expect(login.data.subscriptionExpired).toBe(false);
    expect(login.data.subscriptionStatus).toBe("active");
    expect((await req("POST", "/players", { name: "Licenza Futura", role: "attaccante" }, coach2Token)).status).toBe(201);
    const users = await req("GET", "/admin/users", undefined, adminToken);
    const listed = users.data.find((u: any) => u.id === coach2Id);
    expect(listed.subscriptionExpired).toBe(false);
    expect(listed.subscriptionStatus).toBe("active");
  });

  test("rotazione JWT: token col segreto precedente resta valido e viene rinnovato", async () => {
    const oldIat = Math.floor((Date.now() - 31 * 24 * 60 * 60 * 1000) / 1000);
    const previousToken = await new SignJWT({ userId: coach2Id, email: "coach2@test.it", role: "coach" } as any)
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(oldIat)
      .setExpirationTime(oldIat + 365 * 24 * 60 * 60)
      .sign(new TextEncoder().encode("test-secret-previous"));
    const me = await req("GET", "/auth/me", undefined, previousToken);
    expect(me.status).toBe(200);
    expect(me.data.subscriptionExpired).toBe(false);
    expect(typeof me.data.token).toBe("string");
    expect(me.data.token).not.toBe(previousToken);
    expect((await req("GET", "/auth/me", undefined, me.data.token)).status).toBe(200);
  });

  test("refresh /auth/me conserva tokenVersion: niente logout dopo reset password", async () => {
    // Chi ha resettato/cambiato password ha token_version > 0. Il token
    // riemesso dal refresh deve portare lo stesso tv, altrimenti la
    // chiamata successiva riceve SESSION_INVALID e l'app slogga.
    const client = createClient({ url: `file:${dbPath}` });
    await client.execute({ sql: "UPDATE users SET token_version=3 WHERE id=?", args: [coach2Id] });
    try {
      const oldIat = Math.floor((Date.now() - 31 * 24 * 60 * 60 * 1000) / 1000);
      const oldToken = await new SignJWT({ userId: coach2Id, email: "coach2@test.it", role: "coach", tv: 3 } as any)
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt(oldIat)
        .setExpirationTime(oldIat + 365 * 24 * 60 * 60)
        .sign(new TextEncoder().encode(process.env.JWT_SECRET));
      const me = await req("GET", "/auth/me", undefined, oldToken);
      expect(me.status).toBe(200);
      expect(typeof me.data.token).toBe("string");
      expect((await req("GET", "/auth/me", undefined, me.data.token)).status).toBe(200);
      expect((await req("GET", "/players", undefined, me.data.token)).status).toBe(200);
    } finally {
      await client.execute({ sql: "UPDATE users SET token_version=0 WHERE id=?", args: [coach2Id] });
    }
  });
});

// ─── Fase 2: sedute modificabili, schemi tattici, statistiche corrette ────────
describe("fase 2: sedute modificabili e duplicabili", () => {
  let exA = "", exB = "", sessionId = "";
  test("setup: due esercizi custom e seduta con durata calcolata", async () => {
    const a = await req("POST", "/exercises", { name: "F2 Attivazione", category: "riscaldamento", description: "d", duration: 10, intensity: "bassa" }, coachToken);
    const b = await req("POST", "/exercises", { name: "F2 Tecnica", category: "tecnica", description: "d", duration: 20, intensity: "media" }, coachToken);
    exA = a.data.id; exB = b.data.id;
    const s = await req("POST", "/sessions", { title: "F2 Seduta", date: "2026-12-14", duration: 90, exercises: [{ exerciseId: exA }, { exerciseId: exB, customDuration: 15 }] }, coachToken);
    expect(s.status).toBe(201);
    sessionId = s.data.id;
    expect(s.data.computedDuration).toBe(25); // 10 + 15, non il 90 manuale
    const list = await req("GET", "/sessions", undefined, coachToken);
    expect(list.data.find((x: any) => x.id === sessionId).computedDuration).toBe(25);
  });
  test("modifica titolo/data/note e riordino con durate", async () => {
    expect((await req("PUT", `/sessions/${sessionId}`, { title: "F2 Seduta v2", date: "2026-12-15", notes: "nota" }, coachToken)).status).toBe(200);
    const r = await req("PUT", `/sessions/${sessionId}/exercises`, { exercises: [{ exerciseId: exB, customDuration: 30 }, { exerciseId: exA }] }, coachToken);
    expect(r.status).toBe(200);
    expect(r.data.computedDuration).toBe(40);
    const d = await req("GET", `/sessions/${sessionId}`, undefined, coachToken);
    expect(d.data.title).toBe("F2 Seduta v2");
    expect(d.data.exercises[0].exerciseId).toBe(exB);
    expect(d.data.computedDuration).toBe(40);
  });
  test("duplica seduta su nuova data con gli stessi esercizi", async () => {
    const dup = await req("POST", `/sessions/${sessionId}/duplicate`, { date: "2026-12-21" }, coachToken);
    expect(dup.status).toBe(201);
    expect(dup.data.id).not.toBe(sessionId);
    expect(dup.data.date).toBe("2026-12-21");
    expect(dup.data.exerciseCount).toBe(2);
    expect(dup.data.computedDuration).toBe(40);
    expect((await req("POST", `/sessions/${sessionId}/duplicate`, { date: "non-valida" }, coachToken)).status).toBe(400);
  });
  test("preferiti esercizi sincronizzati e duplicazione esercizio", async () => {
    const fav = await req("POST", `/exercises/${exA}/favorite`, { favorite: true }, coachToken);
    expect(fav.data.isFavorite).toBe(true);
    const list = await req("GET", "/exercises", undefined, coachToken);
    expect(list.data.find((e: any) => e.id === exA).isFavorite).toBe(true);
    expect(list.data.find((e: any) => e.id === exB).isFavorite).toBe(false);
    const dup = await req("POST", `/exercises/${exA}/duplicate`, {}, coachToken);
    expect(dup.status).toBe(201);
    expect(dup.data.isCustom).toBe(true);
    expect(dup.data.name).toContain("(copia)");
  });
});

describe("fase 2: schemi tattici sul server", () => {
  let schemeId = "";
  test("CRUD con proprietà: l'altro coach non vede né tocca lo schema", async () => {
    const inv = await req("POST", "/admin/invite-codes", { count: 1 }, superToken);
    const other = await req("POST", "/auth/register", { email: "coach3@test.it", password: "coach3-password-1", inviteCode: inv.data.codes[0] });
    const otherToken = other.data.token;
    const created = await req("POST", "/tactical-schemes", {
      name: "Pressing 4-3-3", formation: "4-3-3", fieldType: "full", clientId: "board_locale_1",
      data: { players: [{ id: 0, x: 0.5, y: 0.9, label: "POR" }], lines: [], fieldTexts: [] },
    }, coachToken);
    expect(created.status).toBe(201);
    schemeId = created.data.id;
    const list = await req("GET", "/tactical-schemes", undefined, coachToken);
    expect(list.data.some((x: any) => x.id === schemeId)).toBe(true);
    expect((await req("GET", "/tactical-schemes", undefined, otherToken)).data.length).toBe(0);
    expect((await req("PUT", `/tactical-schemes/${schemeId}`, { name: "Rubato" }, otherToken)).status).toBe(404);
    expect((await req("DELETE", `/tactical-schemes/${schemeId}`, undefined, otherToken)).status).toBe(404);
    const upd = await req("PUT", `/tactical-schemes/${schemeId}`, { favorite: true }, coachToken);
    expect(upd.data.favorite).toBe(true);
  });
  test("import migrazione: stesso clientId aggiorna senza duplicare", async () => {
    const imp = await req("POST", "/tactical-schemes/import", { schemes: [
      { clientId: "board_locale_1", name: "Pressing 4-3-3 v2", formation: "4-3-3", fieldType: "full", data: { players: [], lines: [] } },
      { clientId: "board_locale_2", name: "Corner offensivo", formation: "4-3-3", fieldType: "half", data: { players: [], lines: [] } },
    ] }, coachToken);
    expect(imp.data.updated).toBe(1);
    expect(imp.data.imported).toBe(1);
    const list = await req("GET", "/tactical-schemes", undefined, coachToken);
    expect(list.data.filter((x: any) => x.clientId === "board_locale_1").length).toBe(1);
    expect((await req("POST", "/tactical-schemes", { name: "", data: {} }, coachToken)).status).toBe(400);
    expect((await req("DELETE", `/tactical-schemes/${schemeId}`, undefined, coachToken)).status).toBe(200);
  });
});

describe("fase 2: statistiche corrette (minuti, futuro, assist, clean sheet)", () => {
  let gk = "", starter = "", sub = "", scorer = "";
  const past = "2026-12-01";
  const future = "2099-01-01";
  test("setup: partita giocata 80' vinta 2-0 con cambio al 60', gol con assist; partita futura", async () => {
    const mk = async (name: string, role: string) => (await req("POST", "/players", { name, role }, coachToken)).data.id;
    gk = await mk("F2 Portiere", "portiere");
    starter = await mk("F2 Titolare", "difensore");
    sub = await mk("F2 Subentrato", "centrocampista");
    scorer = await mk("F2 Marcatore", "attaccante");
    const ids = [gk, starter, sub, scorer];
    const m = await req("POST", "/matches", { opponent: "F2 Avversario", date: past, formation: "4-3-3", matchDuration: 80 }, coachToken);
    const mid = m.data.id;
    expect((await req("PUT", `/matches/${mid}/convocations`, { playerIds: ids }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${mid}/lineup`, { players: [{ playerId: gk }, { playerId: starter }, { playerId: scorer }] }, coachToken)).status).toBe(200);
    expect((await req("PUT", `/matches/${mid}/substitutions`, { substitutions: [{ playerOutId: starter, playerInId: sub, minute: 60 }] }, coachToken)).status).toBe(200);
    const goals = await req("PUT", `/matches/${mid}/goals`, { goals: [
      { playerId: scorer, assistPlayerId: sub, minute: 70, type: "goal" },
      { playerId: scorer, minute: 75, type: "goal" },
    ], goalsFor: 2, goalsAgainst: 0 }, coachToken);
    expect(goals.status).toBe(200);
    expect((await req("PUT", `/matches/${mid}/ratings`, { ratings: [{ playerId: scorer, rating: 8.5 }] }, coachToken)).status).toBe(200);
    // assist == marcatore → 400
    expect((await req("PUT", `/matches/${mid}/goals`, { goals: [{ playerId: scorer, assistPlayerId: scorer, minute: 1, type: "goal" }] }, coachToken)).status).toBe(400);
    // partita futura con gli stessi convocati/titolari
    const mf = await req("POST", "/matches", { opponent: "F2 Futuro", date: future }, coachToken);
    await req("PUT", `/matches/${mf.data.id}/convocations`, { playerIds: ids }, coachToken);
    await req("PUT", `/matches/${mf.data.id}/lineup`, { players: ids.map(id => ({ playerId: id })) }, coachToken);
  });
  test("minuti dai cambi, V/P/S, clean sheet, assist, futuro escluso", async () => {
    const stStarter = (await req("GET", `/players/${starter}/stats`, undefined, coachToken)).data;
    expect(stStarter.minutesTotal).toBe(60);
    expect(stStarter.presenze).toBe(1);
    expect(stStarter.wins).toBe(1);
    expect(stStarter.cleanSheets).toBe(1);
    const stSub = (await req("GET", `/players/${sub}/stats`, undefined, coachToken)).data;
    expect(stSub.minutesTotal).toBe(20); // 80 - 60
    expect(stSub.subentrato).toBe(1);
    expect(stSub.assists).toBe(1);
    expect(stSub.convocazioniFuture).toBe(1);
    const stGk = (await req("GET", `/players/${gk}/stats`, undefined, coachToken)).data;
    expect(stGk.minutesTotal).toBe(80);
    expect(stGk.cleanSheets).toBe(1);
    const stScorer = (await req("GET", `/players/${scorer}/stats`, undefined, coachToken)).data;
    expect(stScorer.goalsScored).toBe(2);
    expect(stScorer.avgRating).toBe(8.5);
    expect(stScorer.titolare).toBe(1); // la futura non conta
    const top = (await req("GET", "/stats/top-scorers", undefined, coachToken)).data;
    expect(top[0].playerId).toBe(scorer);
    expect(top[0].goals).toBe(2);
    expect(top.find((x: any) => x.playerId === sub).assists).toBe(1);
  });
});

describe("fase 3: import rosa, numeri di maglia, comandi, copia partita, presenze", () => {
  let p1 = "", p2 = "", p3 = "", p4 = "";
  let matchA = "", matchB = "", sessionId = "";

  test("anteprima import: parsing elenco libero e CSV con duplicati", async () => {
    const text = [
      "10 Rossi Mario ATT",
      "Bianchi Luca, 4, DIF",
      "Verdi Paolo",
      "10 Rossi Mario ATT",
      "Neri Sara; 1; POR",
    ].join("\n");
    const r = await req("POST", "/players/import/preview", { text }, coachToken);
    expect(r.status).toBe(200);
    expect(r.data.total).toBe(5);
    expect(r.data.duplicates).toBe(1);
    const rossi = r.data.rows.find((x: any) => x.name === "Rossi Mario");
    expect(rossi.number).toBe(10);
    expect(rossi.role).toBe("attaccante");
    const bianchi = r.data.rows.find((x: any) => x.name === "Bianchi Luca");
    expect(bianchi.number).toBe(4);
    expect(bianchi.role).toBe("difensore");
    const neri = r.data.rows.find((x: any) => x.name === "Neri Sara");
    expect(neri.role).toBe("portiere");
  });

  test("import rosa: inserisce e salta i duplicati", async () => {
    const r = await req("POST", "/players/import", { rows: [
      { name: "Rossi Mario", number: 10, role: "attaccante" },
      { name: "Bianchi Luca", number: 4, role: "difensore" },
      { name: "Verdi Paolo", number: 8, role: "centrocampista" },
      { name: "Rossi Mario", number: 10, role: "attaccante" },
    ] }, coachToken);
    expect(r.status).toBe(201);
    expect(r.data.imported).toBe(3);
    expect(r.data.skipped.length).toBe(1);
    const list = await req("GET", "/players", undefined, coachToken);
    p1 = list.data.find((x: any) => x.name === "Rossi Mario").id;
    p2 = list.data.find((x: any) => x.name === "Bianchi Luca").id;
    p3 = list.data.find((x: any) => x.name === "Verdi Paolo").id;
    const again = await req("POST", "/players/import", { rows: [{ name: "Rossi Mario", number: 10, role: "attaccante" }] }, coachToken);
    expect(again.data.imported).toBe(0);
    expect(again.data.skipped).toContain("Rossi Mario");
  });

  test("numero di maglia di rosa duplicato → avviso non bloccante", async () => {
    const r = await req("POST", "/players", { name: "Gialli Omar", role: "attaccante", number: 10 }, coachToken);
    expect(r.status).toBe(201);
    p4 = r.data.id;
    expect(r.data.numberWarning).toContain("10");
    const ok = await req("PUT", `/players/${p4}`, { number: 77 }, coachToken);
    expect(ok.status).toBe(200);
    expect(ok.data.numberWarning).toBeNull();
  });

  test("convocazioni senza numero esplicito → default di rosa; esplicito vuoto → nessun numero", async () => {
    const m = await req("POST", "/matches", { opponent: "Fase3 A", date: "2027-01-05", formation: "4-3-3" }, coachToken);
    expect(m.status).toBe(201);
    matchA = m.data.id;
    const c1 = await req("PUT", `/matches/${matchA}/convocations`, { playerIds: [p1, p2, p3, p4] }, coachToken);
    expect(c1.status).toBe(200);
    const det = await req("GET", `/matches/${matchA}`, undefined, coachToken);
    const rossiCv = det.data.convocations.find((cv: any) => cv.playerId === p1);
    expect(rossiCv.jerseyNumber).toBe(10);
    const c2 = await req("PUT", `/matches/${matchA}/convocations`, { playerIds: [p1, p2, p3, p4], jerseyNumbers: { [p1]: "" } }, coachToken);
    expect(c2.status).toBe(200);
    const det2 = await req("GET", `/matches/${matchA}`, undefined, coachToken);
    expect(det2.data.convocations.find((cv: any) => cv.playerId === p1).jerseyNumber).toBeNull();
    // Ripristina i numeri di rosa per i test successivi
    await req("PUT", `/matches/${matchA}/convocations`, { playerIds: [p1, p2, p3, p4] }, coachToken);
  });

  test("comandi partita: salvataggio, doppia assegnazione situazionale consentita, validazione", async () => {
    const put = await req("PUT", `/matches/${matchA}/comandi`, {
      assignments: {
        "corner_off.batte_dx": [p1],
        "corner_off.secondo_palo": [p1, p3],
        "corner_off.blocco": [p1],
        "rigoristi.rig1": [p1],
        "barriera.bar1": [p2],
      },
      rowNotes: { "corner_off.blocco": "Blocco sul primo difensore" },
      matchNotes: "Pressione alta",
    }, coachToken);
    expect(put.status).toBe(200);
    expect(put.data.assignments["corner_off.secondo_palo"]).toEqual([p1, p3]);
    const bad = await req("PUT", `/matches/${matchA}/comandi`, { assignments: { "corner_off.batte_dx": ["inesistente"] } }, coachToken);
    expect(bad.status).toBe(400);
    const badRow = await req("PUT", `/matches/${matchA}/comandi`, { assignments: { "riga.finta": [p1] } }, coachToken);
    expect(badRow.status).toBe(400);
    const get = await req("GET", `/matches/${matchA}/comandi`, undefined, coachToken);
    expect(get.data.matchNotes).toBe("Pressione alta");
    expect(get.data.assignments["corner_off.blocco"]).toEqual([p1]);
  });

  test("comandi partita: proprietà — l'altro coach non legge né scrive", async () => {
    const login2 = await req("POST", "/auth/login", { email: "coach2@test.it", password: "coach2-password-1" });
    expect(login2.status).toBe(200);
    const t2 = login2.data.token;
    const read = await req("GET", `/matches/${matchA}/comandi`, undefined, t2);
    expect(read.status).toBe(404);
    const write = await req("PUT", `/matches/${matchA}/comandi`, { assignments: {} }, t2);
    expect(write.status).toBe(404);
    const copy = await req("POST", `/matches/${matchA}/copy-from-previous`, {}, t2);
    expect(copy.status).toBe(404);
  });

  test("copia dalla scorsa partita: convocati, formazione, specialisti e comandi", async () => {
    const lineup = await req("PUT", `/matches/${matchA}/lineup`, { players: [
      { playerId: p1, positionRole: "PC", jerseyNumber: 10, isPenaltyTaker: true, penaltyOrder: 1, posX: 0.5, posY: 0.2 },
      { playerId: p2, positionRole: "DC", jerseyNumber: 4, isWallPlayer: true, wallOrder: 1, posX: 0.4, posY: 0.8 },
    ] }, coachToken);
    expect(lineup.status).toBe(200);
    const m2 = await req("POST", "/matches", { opponent: "Fase3 B", date: "2027-01-12" }, coachToken);
    matchB = m2.data.id;
    const cand = await req("GET", `/matches/${matchB}/previous-candidate`, undefined, coachToken);
    expect(cand.data.previous).not.toBeNull();
    const copy = await req("POST", `/matches/${matchB}/copy-from-previous`, { fromMatchId: matchA }, coachToken);
    expect(copy.status).toBe(200);
    expect(copy.data.convocati).toBe(4);
    expect(copy.data.titolari).toBe(2);
    expect(copy.data.formation).toBe("4-3-3");
    const det = await req("GET", `/matches/${matchB}`, undefined, coachToken);
    expect(det.data.formation).toBe("4-3-3");
    expect(det.data.convocations.length).toBe(4);
    const rossiLine = det.data.lineup.find((l: any) => l.playerId === p1);
    expect(rossiLine.isPenaltyTaker).toBeTruthy();
    expect(rossiLine.penaltyOrder).toBe(1);
    expect(det.data.comandi.assignments["rigoristi.rig1"]).toEqual([p1]);
    expect(det.data.comandi.matchNotes).toBe("Pressione alta");
    // Copia su se stessa → 400
    const self = await req("POST", `/matches/${matchB}/copy-from-previous`, { fromMatchId: matchB }, coachToken);
    expect(self.status).toBe(400);
  });

  test("override manuale ruolo (roleManual): persiste via PATCH e copia partita", async () => {
    const patch = await req("PATCH", `/matches/${matchA}/lineup`, { players: [
      { playerId: p2, positionRole: "LIB", roleManual: true },
    ] }, coachToken);
    expect(patch.status).toBe(200);
    const det = await req("GET", `/matches/${matchA}`, undefined, coachToken);
    const line = det.data.lineup.find((l: any) => l.playerId === p2);
    expect(line.positionRole).toBe("LIB");
    expect(line.roleManual).toBeTruthy();
    // tipo non valido → 400
    const bad = await req("PATCH", `/matches/${matchA}/lineup`, { players: [
      { playerId: p2, roleManual: "si" },
    ] }, coachToken);
    expect(bad.status).toBe(400);
    // ritorno ad automatico
    const auto = await req("PATCH", `/matches/${matchA}/lineup`, { players: [
      { playerId: p2, positionRole: "DC", roleManual: false },
    ] }, coachToken);
    expect(auto.status).toBe(200);
    const det2 = await req("GET", `/matches/${matchA}`, undefined, coachToken);
    expect(det2.data.lineup.find((l: any) => l.playerId === p2).roleManual).toBeFalsy();
  });

  test("creazione partita con copia immediata (copyFromPrevious)", async () => {
    const m3 = await req("POST", "/matches", { opponent: "Fase3 C", date: "2027-01-19", copyFromMatchId: matchB }, coachToken);
    expect(m3.status).toBe(201);
    expect(m3.data.copied.convocati).toBe(4);
    const det = await req("GET", `/matches/${m3.data.id}`, undefined, coachToken);
    expect(det.data.lineup.length).toBe(2);
  });

  test("presenze allenamento: CRUD, statistiche giocatore e squadra", async () => {
    const sess = await req("POST", "/sessions", { title: "Allenamento Fase3", date: "2026-12-02" }, coachToken);
    expect(sess.status).toBe(201);
    sessionId = sess.data.id;
    const put = await req("PUT", `/sessions/${sessionId}/attendance`, { entries: [
      { playerId: p1, status: "present" },
      { playerId: p2, status: "absent" },
      { playerId: p3, status: "excused" },
    ] }, coachToken);
    expect(put.status).toBe(200);
    const bad = await req("PUT", `/sessions/${sessionId}/attendance`, { entries: [{ playerId: p1, status: "forse" }] }, coachToken);
    expect(bad.status).toBe(400);
    const get = await req("GET", `/sessions/${sessionId}/attendance`, undefined, coachToken);
    expect(get.data.entries.find((e: any) => e.playerId === p1).status).toBe("present");
    expect(get.data.entries.find((e: any) => e.playerId === p4).status).toBeNull();
    const stats = await req("GET", `/players/${p1}/stats`, undefined, coachToken);
    expect(stats.data.attendance.present).toBe(1);
    expect(stats.data.attendance.percent).toBe(100);
    const squad = await req("GET", "/stats/attendance", undefined, coachToken);
    expect(squad.status).toBe(200);
    expect(squad.data.squadPercent).toBe(33);
    // Rimozione di una presenza (status null)
    const del = await req("PUT", `/sessions/${sessionId}/attendance`, { entries: [{ playerId: p2, status: null }] }, coachToken);
    expect(del.status).toBe(200);
    const get2 = await req("GET", `/sessions/${sessionId}/attendance`, undefined, coachToken);
    expect(get2.data.entries.find((e: any) => e.playerId === p2).status).toBeNull();
  });

  test("presenze: proprietà — l'altro coach non accede", async () => {
    const login2 = await req("POST", "/auth/login", { email: "coach2@test.it", password: "coach2-password-1" });
    const t2 = login2.data.token;
    const read = await req("GET", `/sessions/${sessionId}/attendance`, undefined, t2);
    expect(read.status).toBe(404);
    const write = await req("PUT", `/sessions/${sessionId}/attendance`, { entries: [] }, t2);
    expect(write.status).toBe(404);
  });
});

// ─── Comandi Partita: struttura personalizzata per allenatore ────────────────
describe("comandi partita: struttura personalizzata per allenatore", () => {
  let tp1 = "", tp2 = "", tMatch = "", tMatch2 = "";
  let customStructure: any;

  test("setup: giocatori, partita e comandi sulla struttura predefinita", async () => {
    const a = await req("POST", "/players", { name: "Struttura Uno", role: "attaccante", number: 21 }, coachToken);
    const b = await req("POST", "/players", { name: "Struttura Due", role: "difensore", number: 22 }, coachToken);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    tp1 = a.data.id; tp2 = b.data.id;
    const m = await req("POST", "/matches", { opponent: "Struttura FC", date: "2027-02-01" }, coachToken);
    expect(m.status).toBe(201);
    tMatch = m.data.id;
    await req("PUT", `/matches/${tMatch}/convocations`, { playerIds: [tp1, tp2] }, coachToken);
    const put = await req("PUT", `/matches/${tMatch}/comandi`, {
      assignments: { "corner_off.batte_dx": [tp1], "barriera.bar1": [tp2] },
      rowNotes: { "barriera.bar1": "Nota barriera" },
    }, coachToken);
    expect(put.status).toBe(200);
  });

  test("GET /comandi-structure: predefinita (customized false) per chi non ha personalizzato", async () => {
    const g = await req("GET", "/comandi-structure", undefined, coachToken);
    expect(g.status).toBe(200);
    expect(g.data.customized).toBe(false);
    expect(g.data.structure.length).toBe(6);
    expect(g.data.structure[0].key).toBe("corner_off");
    expect(g.data.structure[0].rows.some((r: any) => r.key === "batte_dx")).toBe(true);
  });

  test("PUT struttura personalizzata: rinomina con chiave stabile, riordino, compito eliminato, nuova sezione", async () => {
    const g = await req("GET", "/comandi-structure", undefined, coachToken);
    customStructure = JSON.parse(JSON.stringify(g.data.structure));
    // Rinomina dell'etichetta mantenendo la chiave
    customStructure[0].rows.find((r: any) => r.key === "batte_dx").label = "Batte da destra";
    // Riordino: "treno" in testa ai corner offensivi
    const rows = customStructure[0].rows;
    const treno = rows.splice(rows.findIndex((r: any) => r.key === "treno"), 1)[0];
    rows.unshift(treno);
    // Eliminazione del compito barriera.bar1
    const barr = customStructure.find((sec: any) => sec.key === "barriera");
    barr.rows = barr.rows.filter((r: any) => r.key !== "bar1");
    // Nuova sezione con nuovi compiti
    customStructure.push({ key: "rimesse", title: "Rimesse laterali", rows: [
      { key: "rimessa_dx", label: "Rimessa da DX" }, { key: "rimessa_sx", label: "Rimessa da SX" },
    ] });
    const put = await req("PUT", "/comandi-structure", { structure: customStructure }, coachToken);
    expect(put.status).toBe(200);
    expect(put.data.success).toBe(true);
    expect(put.data.customized).toBe(true);
    const g2 = await req("GET", "/comandi-structure", undefined, coachToken);
    expect(g2.data.customized).toBe(true);
    expect(g2.data.structure).toEqual(customStructure);
    expect(g2.data.structure[0].rows[0].key).toBe("treno");
  });

  test("le assegnazioni salvate prima della rinomina restano (chiave preservata)", async () => {
    const get = await req("GET", `/matches/${tMatch}/comandi`, undefined, coachToken);
    expect(get.data.assignments["corner_off.batte_dx"]).toEqual([tp1]);
  });

  test("copia dalla scorsa partita: rispetta la struttura attuale (nuovi vuoti, eliminati esclusi, rinominati copiati)", async () => {
    const m2 = await req("POST", "/matches", { opponent: "Struttura FC 2", date: "2027-02-08" }, coachToken);
    expect(m2.status).toBe(201);
    tMatch2 = m2.data.id;
    const copy = await req("POST", `/matches/${tMatch2}/copy-from-previous`, { fromMatchId: tMatch }, coachToken);
    expect(copy.status).toBe(200);
    const get = await req("GET", `/matches/${tMatch2}/comandi`, undefined, coachToken);
    expect(get.data.assignments["corner_off.batte_dx"]).toEqual([tp1]); // compito rinominato: copiato
    expect(get.data.assignments["rimesse.rimessa_dx"]).toBeUndefined(); // compito nuovo: vuoto
    expect(get.data.assignments["barriera.bar1"]).toBeUndefined(); // compito eliminato: non copiato
    expect(get.data.rowNotes["barriera.bar1"]).toBeUndefined(); // nota del compito eliminato: non copiata
  });

  test("PUT comandi: nuovo compito personalizzato ok; chiave eliminata o sconosciuta → 400", async () => {
    const ok = await req("PUT", `/matches/${tMatch}/comandi`, {
      assignments: { "corner_off.batte_dx": [tp1], "rimesse.rimessa_dx": [tp2] },
    }, coachToken);
    expect(ok.status).toBe(200);
    expect(ok.data.assignments["rimesse.rimessa_dx"]).toEqual([tp2]);
    const deleted = await req("PUT", `/matches/${tMatch}/comandi`, { assignments: { "barriera.bar1": [tp2] } }, coachToken);
    expect(deleted.status).toBe(400);
    const unknown = await req("PUT", `/matches/${tMatch}/comandi`, { assignments: { "rimesse.finta": [tp2] } }, coachToken);
    expect(unknown.status).toBe(400);
  });

  test("strutture non valide → 400 e struttura salvata invariata", async () => {
    const cases: any[] = [
      [{ key: "a", title: "A", rows: [{ key: "r1", label: "R1" }] }, { key: "a", title: "B", rows: [{ key: "r2", label: "R2" }] }], // sezione duplicata
      [{ key: "a", title: "A", rows: [{ key: "r1", label: "R1" }, { key: "r1", label: "R1 bis" }] }], // compito duplicato
      [{ key: "a", title: "A", rows: [{ key: "r1", label: "   " }] }], // etichetta vuota
      [{ key: "a", title: "", rows: [{ key: "r1", label: "R1" }] }], // titolo vuoto
      [{ key: "chiave non valida!", title: "A", rows: [{ key: "r1", label: "R1" }] }], // chiave non valida
      [{ key: "a", title: "A", rows: [] }], // nessun compito in totale
      Array.from({ length: 13 }, (_, i) => ({ key: `s${i}`, title: `S${i}`, rows: [{ key: "r", label: "R" }] })), // >12 sezioni
      "non-un-array",
    ];
    for (const structure of cases) {
      const r = await req("PUT", "/comandi-structure", { structure }, coachToken);
      expect(r.status).toBe(400);
    }
    const g = await req("GET", "/comandi-structure", undefined, coachToken);
    expect(g.data.structure).toEqual(customStructure);
  });

  test("isolamento per utente: la struttura di un coach non tocca l'altro", async () => {
    const login2 = await req("POST", "/auth/login", { email: "coach2@test.it", password: "coach2-password-1" });
    expect(login2.status).toBe(200);
    const t2 = login2.data.token;
    const g2 = await req("GET", "/comandi-structure", undefined, t2);
    expect(g2.data.customized).toBe(false);
    expect(g2.data.structure.length).toBe(6);
    const put2 = await req("PUT", "/comandi-structure", { structure: [
      { key: "solo", title: "Solo coach2", rows: [{ key: "task1", label: "Compito coach2" }] },
    ] }, t2);
    expect(put2.status).toBe(200);
    const g1 = await req("GET", "/comandi-structure", undefined, coachToken);
    expect(g1.data.structure).toEqual(customStructure);
    const reset2 = await req("POST", "/comandi-structure/reset", {}, t2);
    expect(reset2.status).toBe(200);
    expect(reset2.data.customized).toBe(false);
  });

  test("reset: torna la struttura predefinita e le chiavi personalizzate non sono più accettate", async () => {
    const reset = await req("POST", "/comandi-structure/reset", {}, coachToken);
    expect(reset.status).toBe(200);
    expect(reset.data.customized).toBe(false);
    expect(reset.data.structure.length).toBe(6);
    expect(reset.data.structure[0].key).toBe("corner_off");
    const g = await req("GET", "/comandi-structure", undefined, coachToken);
    expect(g.data.customized).toBe(false);
    const customKey = await req("PUT", `/matches/${tMatch}/comandi`, { assignments: { "rimesse.rimessa_dx": [tp2] } }, coachToken);
    expect(customKey.status).toBe(400);
    const defaultKey = await req("PUT", `/matches/${tMatch}/comandi`, { assignments: { "barriera.bar1": [tp2] } }, coachToken);
    expect(defaultKey.status).toBe(200);
  });
});

// ─── ONBOARDING "Inizia da qui, Mister" ──────────────────────────────────────
describe("onboarding persistito lato server", () => {
  let obToken = "";

  test("nuovo coach: guida visibile, passi tutti da fare", async () => {
    const codes = await req("POST", "/admin/invite-codes", { count: 1 }, superToken);
    const reg = await req("POST", "/auth/register", { email: "onboarding@test.it", password: "onboarding-1", inviteCode: codes.data.codes[0] });
    expect(reg.status).toBe(201);
    obToken = reg.data.token;
    const st = await req("GET", "/onboarding", undefined, obToken);
    expect(st.status).toBe(200);
    expect(st.data.hidden).toBe(false);
    expect(st.data.allDone).toBe(false);
    expect(st.data.steps).toEqual({ roster: false, session: false, match: false, library: false });
    expect(st.data.completedAt).toBeNull();
  });

  test("complete prima di aver fatto i passi → 400; azione sconosciuta → 400", async () => {
    expect((await req("PATCH", "/onboarding", { action: "complete" }, obToken)).status).toBe(400);
    expect((await req("PATCH", "/onboarding", { action: "boh" }, obToken)).status).toBe(400);
    expect((await req("GET", "/onboarding")).status).toBe(401);
  });

  test("Nascondi: nascosta per sempre, Annulla la ripristina", async () => {
    const d = await req("PATCH", "/onboarding", { action: "dismiss" }, obToken);
    expect(d.status).toBe(200);
    expect(d.data.hidden).toBe(true);
    expect(d.data.dismissedAt).not.toBeNull();
    // Persiste: una nuova lettura la trova ancora nascosta
    const again = await req("GET", "/onboarding", undefined, obToken);
    expect(again.data.hidden).toBe(true);
    expect(again.data.dismissedAt).toBe(d.data.dismissedAt);
    const u = await req("PATCH", "/onboarding", { action: "undismiss" }, obToken);
    expect(u.status).toBe(200);
    expect(u.data.hidden).toBe(false);
    expect(u.data.dismissedAt).toBeNull();
  });

  test("passi reali: rosa, seduta, partita, libreria → completamento persistito", async () => {
    expect((await req("POST", "/players", { name: "Ob Uno", role: "difensore" }, obToken)).status).toBe(201);
    expect((await req("POST", "/sessions", { title: "Prima seduta", date: "2026-12-15" }, obToken)).status).toBe(201);
    expect((await req("POST", "/matches", { opponent: "Ob FC", date: "2026-12-19" }, obToken)).status).toBe(201);
    const mid = await req("GET", "/onboarding", undefined, obToken);
    expect(mid.data.steps).toEqual({ roster: true, session: true, match: true, library: false });
    expect(mid.data.hidden).toBe(false);
    const lib = await req("PATCH", "/onboarding", { action: "library-seen" }, obToken);
    expect(lib.status).toBe(200);
    expect(lib.data.allDone).toBe(true);
    expect(lib.data.hidden).toBe(true);
    expect(lib.data.completedAt).not.toBeNull();
    // complete è idempotente e non sposta la data di completamento
    const comp = await req("PATCH", "/onboarding", { action: "complete" }, obToken);
    expect(comp.status).toBe(200);
    expect(comp.data.completedAt).toBe(lib.data.completedAt);
  });

  test("dopo il completamento non ricompare: dismiss/undismiss non la riaprono", async () => {
    const d = await req("PATCH", "/onboarding", { action: "dismiss" }, obToken);
    expect(d.data.hidden).toBe(true);
    expect(d.data.completedAt).not.toBeNull();
    const u = await req("PATCH", "/onboarding", { action: "undismiss" }, obToken);
    expect(u.data.hidden).toBe(true);
    expect(u.data.completedAt).not.toBeNull();
    const me = await req("GET", "/auth/me", undefined, obToken);
    expect(me.data.onboardingCompletedAt).not.toBeNull();
    // Isolamento: il coach principale non è toccato dallo stato altrui
    const other = await req("GET", "/onboarding", undefined, coachToken);
    expect(other.data.completedAt === null || other.data.allDone).toBe(true);
  });
});

// ─── TUTORIAL DI PRIMO ACCESSO ───────────────────────────────────────────────
describe("tutorial di primo accesso", () => {
  let tutToken = "";

  test("nuovo coach: tutorial mai visto (tutorialSeenAt null)", async () => {
    const codes = await req("POST", "/admin/invite-codes", { count: 1 }, superToken);
    const reg = await req("POST", "/auth/register", { email: "tutorial@test.it", password: "tutorial-1", inviteCode: codes.data.codes[0] });
    expect(reg.status).toBe(201);
    tutToken = reg.data.token;
    const st = await req("GET", "/onboarding", undefined, tutToken);
    expect(st.status).toBe(200);
    expect(st.data.tutorialSeenAt).toBeNull();
    const me = await req("GET", "/auth/me", undefined, tutToken);
    expect(me.data.tutorialSeenAt).toBeNull();
  });

  test("tutorial-seen: si segna una volta e persiste", async () => {
    const seen = await req("PATCH", "/onboarding", { action: "tutorial-seen" }, tutToken);
    expect(seen.status).toBe(200);
    expect(seen.data.tutorialSeenAt).not.toBeNull();
    const again = await req("GET", "/onboarding", undefined, tutToken);
    expect(again.data.tutorialSeenAt).toBe(seen.data.tutorialSeenAt);
  });

  test("revisione manuale: tutorial-seen ripetuto non sposta la data", async () => {
    const first = await req("GET", "/onboarding", undefined, tutToken);
    const replay = await req("PATCH", "/onboarding", { action: "tutorial-seen" }, tutToken);
    expect(replay.status).toBe(200);
    expect(replay.data.tutorialSeenAt).toBe(first.data.tutorialSeenAt);
    const me = await req("GET", "/auth/me", undefined, tutToken);
    expect(me.data.tutorialSeenAt).toBe(first.data.tutorialSeenAt);
  });

  test("il tutorial non interferisce con la checklist onboarding", async () => {
    const st = await req("GET", "/onboarding", undefined, tutToken);
    expect(st.data.hidden).toBe(false);
    expect(st.data.allDone).toBe(false);
    // Isolamento: il coach onboarding ha il suo flag indipendente
    const other = await req("GET", "/onboarding", undefined, coachToken);
    expect(other.data.tutorialSeenAt === null || typeof other.data.tutorialSeenAt === "number").toBe(true);
  });
});

// ─── TEMA E PERSONALIZZAZIONE SQUADRA ────────────────────────────────────────
describe("tema e personalizzazione squadra", () => {
  let temaToken = "";

  test("nuovo coach: nessun tema scelto (themeId null → default Chiaro lato client), hint mai visto", async () => {
    const codes = await req("POST", "/admin/invite-codes", { count: 1 }, superToken);
    const reg = await req("POST", "/auth/register", { email: "tema@test.it", password: "tema-password-1", inviteCode: codes.data.codes[0] });
    expect(reg.status).toBe(201);
    temaToken = reg.data.token;
    const p = await req("GET", "/profile", undefined, temaToken);
    expect(p.status).toBe(200);
    expect(p.data.themeId).toBeNull();
    expect(p.data.teamColor).toBeNull();
    expect(p.data.personalizeHintSeenAt).toBeNull();
  });

  test("scelta tema persiste sul server (Verde, Scuro, Personalizzato)", async () => {
    const put = await req("PUT", "/profile", { themeId: "green" }, temaToken);
    expect(put.status).toBe(200);
    let p = await req("GET", "/profile", undefined, temaToken);
    expect(p.data.themeId).toBe("green");
    const put2 = await req("PUT", "/profile", { themeId: "custom", themeCustomPrimary: "#e63946", themeCustomAccent: "#ffd700" }, temaToken);
    expect(put2.status).toBe(200);
    p = await req("GET", "/profile", undefined, temaToken);
    expect(p.data.themeId).toBe("custom");
    expect(p.data.themeCustomPrimary).toBe("#e63946");
    expect(p.data.themeCustomAccent).toBe("#ffd700");
  });

  test("tema e colori non validi → 400", async () => {
    expect((await req("PUT", "/profile", { themeId: "arcobaleno" }, temaToken)).status).toBe(400);
    expect((await req("PUT", "/profile", { themeCustomPrimary: "rosso" }, temaToken)).status).toBe(400);
    expect((await req("PUT", "/profile", { teamColor: "#12345" }, temaToken)).status).toBe(400);
    expect((await req("PUT", "/profile", { teamColor: "blu" }, temaToken)).status).toBe(400);
  });

  test("colore squadra persiste e si può azzerare", async () => {
    const put = await req("PUT", "/profile", { teamColor: "#1d4ed8" }, temaToken);
    expect(put.status).toBe(200);
    let p = await req("GET", "/profile", undefined, temaToken);
    expect(p.data.teamColor).toBe("#1d4ed8");
    const clear = await req("PUT", "/profile", { teamColor: null }, temaToken);
    expect(clear.status).toBe(200);
    p = await req("GET", "/profile", undefined, temaToken);
    expect(p.data.teamColor).toBeNull();
  });

  test("card personalizzazione: si segna vista una sola volta", async () => {
    const put = await req("PUT", "/profile", { personalizeHintSeen: true }, temaToken);
    expect(put.status).toBe(200);
    const p1 = await req("GET", "/profile", undefined, temaToken);
    expect(p1.data.personalizeHintSeenAt).not.toBeNull();
    await req("PUT", "/profile", { personalizeHintSeen: true }, temaToken);
    const p2 = await req("GET", "/profile", undefined, temaToken);
    expect(p2.data.personalizeHintSeenAt).toBe(p1.data.personalizeHintSeenAt);
  });

  test("isolamento: le preferenze di un utente non toccano gli altri", async () => {
    const p = await req("GET", "/profile", undefined, coachToken);
    expect(p.data.themeId).toBeNull();
    expect(p.data.teamColor).toBeNull();
  });
});


// ─── NOME/COGNOME: inversione autonoma profilo e rosa ────────────────────────
describe("nome/cognome strutturati e inversione autonoma", () => {
  let tok = "";
  let marioId = "", lucaId = "";

  test("profilo mister: nome/cognome separati, invertibili, name sincronizzato", async () => {
    const codes = await req("POST", "/admin/invite-codes", { count: 1 }, superToken);
    const reg = await req("POST", "/auth/register", { email: "nomi@test.it", password: "nomi-password-1", inviteCode: codes.data.codes[0] });
    expect(reg.status).toBe(201);
    tok = reg.data.token;
    const put = await req("PUT", "/profile", { firstName: "Christian", lastName: "Codognotto", nickname: "" }, tok);
    expect(put.status).toBe(200);
    let p = await req("GET", "/profile", undefined, tok);
    expect(p.data.firstName).toBe("Christian");
    expect(p.data.lastName).toBe("Codognotto");
    expect(p.data.name).toBe("Christian Codognotto");
    // Inversione campi dal form profilo
    await req("PUT", "/profile", { firstName: "Codognotto", lastName: "Christian", nickname: "" }, tok);
    p = await req("GET", "/profile", undefined, tok);
    expect(p.data.name).toBe("Codognotto Christian");
  });

  test("giocatori: inversione singolo scambia i campi, cognome Comandi si inverte", async () => {
    const a = await req("POST", "/players", { firstName: "Mario", lastName: "De Rossi", role: "attaccante", number: 9 }, tok);
    expect(a.status).toBe(201);
    expect(a.data.name).toBe("Mario De Rossi");
    expect(a.data.surname).toBe("De Rossi");
    marioId = a.data.id;
    const b = await req("POST", "/players", { name: "Luca Bianchi", role: "difensore", number: 4 }, tok);
    expect(b.status).toBe(201);
    lucaId = b.data.id;

    const swap = await req("POST", "/players/swap-names", { playerIds: [marioId] }, tok);
    expect(swap.status).toBe(200);
    expect(swap.data.updated).toBe(1);
    expect(swap.data.players[0].name).toBe("De Rossi Mario");
    // 15/12/2026: l'inversione scambia i campi veri, quindi anche il
    // cognome per Comandi/formazione/PDF si inverte (prima restava quello
    // vecchio e chi aveva salvato al contrario vedeva il nome nei Comandi).
    expect(swap.data.players[0].surname).toBe("Mario");
    expect(swap.data.players[0].firstName).toBe("De Rossi");
    expect(swap.data.players[0].lastName).toBe("Mario");

    const list = await req("GET", "/players", undefined, tok);
    const luca = list.data.find((x: any) => x.id === lucaId);
    expect(luca.name).toBe("Luca Bianchi"); // singolo: gli altri non si toccano
  });

  test("inversione tutta la rosa e ritorno, isolamento altri coach", async () => {
    const bulk = await req("POST", "/players/swap-names", { all: true }, tok);
    expect(bulk.status).toBe(200);
    expect(bulk.data.updated).toBe(2);
    let list = await req("GET", "/players", undefined, tok);
    const byId = Object.fromEntries(list.data.map((x: any) => [x.id, x]));
    expect(byId[marioId].name).toBe("Mario De Rossi"); // reinvertito
    expect(byId[marioId].surname).toBe("De Rossi");
    expect(byId[lucaId].name).toBe("Bianchi Luca");
    expect(byId[lucaId].surname).toBe("Luca"); // cognome invertito anche in massa

    // Un altro coach non può invertire i giocatori altrui
    const other = await req("POST", "/players/swap-names", { playerIds: [lucaId] }, coachToken);
    expect(other.status).toBe(404);
    list = await req("GET", "/players", undefined, tok);
    expect(list.data.find((x: any) => x.id === lucaId).name).toBe("Bianchi Luca");
    expect(list.data.find((x: any) => x.id === lucaId).surname).toBe("Luca");
  });

  test("modifica scheda: campi nome/cognome e ordine Cognome Nome", async () => {
    const put = await req("PUT", `/players/${lucaId}`, { firstName: "Luca", lastName: "Bianchi", nameOrder: "last-first" }, tok);
    expect(put.status).toBe(200);
    const list = await req("GET", "/players", undefined, tok);
    const luca = list.data.find((x: any) => x.id === lucaId);
    expect(luca.name).toBe("Bianchi Luca");
    expect(luca.surname).toBe("Bianchi");
    expect((await req("PUT", `/players/${lucaId}`, { nameOrder: "cognome-nome" }, tok)).status).toBe(400);
  });

  test("rosa salvata Cognome Nome: correggi cognome senza cambiare scritta; import idem", async () => {
    // Vecchio salvataggio testo libero "Rossi Mario": senza correzione il
    // cognome calcolato sarebbe Mario (il nome) nei Comandi piazzati.
    const legacy = await req("POST", "/players", { name: "Rossi Mario", role: "attaccante", number: 10 }, tok);
    expect(legacy.status).toBe(201);
    const fix = await req("POST", "/players/swap-names", { playerIds: [legacy.data.id], mode: "reinterpret" }, tok);
    expect(fix.status).toBe(200);
    expect(fix.data.players[0].name).toBe("Rossi Mario");
    expect(fix.data.players[0].firstName).toBe("Mario");
    expect(fix.data.players[0].lastName).toBe("Rossi");
    expect(fix.data.players[0].surname).toBe("Rossi");

    // Caso amico 15/12/2026: salvato "Rossi Mario" (cognome al posto del
    // nome), il semplice tasto Inverti deve portare Rossi nei Comandi.
    const wrong = await req("POST", "/players", { firstName: "Rossi", lastName: "Mario", role: "attaccante", number: 11 }, tok);
    expect(wrong.data.surname).toBe("Mario"); // prima: nei Comandi usciva il nome
    const inv = await req("POST", "/players/swap-names", { playerIds: [wrong.data.id] }, tok);
    expect(inv.data.players[0].name).toBe("Mario Rossi");
    expect(inv.data.players[0].firstName).toBe("Mario");
    expect(inv.data.players[0].lastName).toBe("Rossi");
    expect(inv.data.players[0].surname).toBe("Rossi"); // ora Comandi/formazione/PDF: Rossi
    const back = await req("POST", "/players/swap-names", { playerIds: [wrong.data.id] }, tok);
    expect(back.data.players[0].name).toBe("Rossi Mario");
    expect(back.data.players[0].surname).toBe("Mario"); // reinversione ripristina

    const imp = await req("POST", "/players/import", { rows: [{ name: "Verdi Paolo", number: 8, role: "centrocampista" }] }, tok);
    expect(imp.status).toBe(201);
    const list = await req("GET", "/players", undefined, tok);
    const verdi = list.data.find((x: any) => x.name === "Verdi Paolo");
    expect(verdi.firstName).toBe("Paolo");
    expect(verdi.lastName).toBe("Verdi");
    expect(verdi.surname).toBe("Verdi");
  });
});

// ─── STRIPE BILLING: feature flag e offerta AIAC ─────────────────────────────
describe("Stripe Billing", () => {
  test("billing disattivato: checkout 503 senza bloccare l'app", async () => {
    const r = await req("POST", "/billing/checkout", {}, coachToken);
    expect(r.status).toBe(503);
    expect(r.data.code).toBe("billing_disabled");
    const me = await req("GET", "/auth/me", undefined, coachToken);
    expect(me.status).toBe(200);
    expect(me.data.billingEnabled).toBe(false);
  });

  test("codice invito AIAC propaga l'offerta al nuovo coach", async () => {
    const codes = await req("POST", "/admin/invite-codes", { count: 1, offer: "aiac" }, superToken);
    expect(codes.status).toBe(201);
    expect(codes.data.offer).toBe("aiac");
    const reg = await req("POST", "/auth/register", {
      email: "aiac@test.it",
      password: "aiac-password-1",
      inviteCode: codes.data.codes[0],
    });
    expect(reg.status).toBe(201);
    const me = await req("GET", "/auth/me", undefined, reg.data.token);
    expect(me.data.billingOffer).toBe("aiac");
    expect(me.data.hasStripeSubscription).toBe(false);
  });

  test("offerta invito non valida → 400", async () => {
    const r = await req("POST", "/admin/invite-codes", { count: 1, offer: "sconto-libero" }, superToken);
    expect(r.status).toBe(400);
  });

  test("webhook con billing disattivato → 503", async () => {
    const r = await req("POST", "/billing/webhook", { id: "evt_test", type: "invoice.paid" });
    expect(r.status).toBe(503);
  });
});

// ─── STRIPE: doppio checkout (webhook perso) e cancellazione coach ──────────
// Stripe è mockato sostituendo fetch globale ed env di test solo dentro
// ogni test: nessuna chiamata reale, billing torna disattivato dopo.
describe("Stripe: guard checkout e cancellazione coach", () => {
  const periodEnd = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;
  const jsonRes = (body: any, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json" },
  });
  const subObj = (id: string, customer: string, status: string, userId: string) => ({
    id, customer, status,
    current_period_end: periodEnd,
    ...(status === "canceled" ? { ended_at: Math.floor(Date.now() / 1000) } : {}),
    metadata: { coachboard_user_id: userId },
  });

  async function withStripeMock(
    handler: (url: string, method: string) => Response,
    fn: (calls: { method: string; url: string }[]) => Promise<void>,
  ) {
    const env = {
      STRIPE_BILLING_ENABLED: "true",
      STRIPE_MODE: "test",
      STRIPE_SECRET_KEY: "sk_test_mock",
      STRIPE_PRICE_ID: "price_annual",
      STRIPE_WEBHOOK_SECRET: "whsec_mock",
      APP_BASE_URL: "https://app.misterprolab.it",
    };
    const previous = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    const calls: { method: string; url: string }[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: any, init: any) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url: String(url) });
      return handler(String(url), method);
    }) as typeof fetch;
    try {
      await fn(calls);
    } finally {
      globalThis.fetch = originalFetch;
      for (const [k, v] of Object.entries(previous)) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  }

  async function makeCoach(email: string) {
    const codes = await req("POST", "/admin/invite-codes", { count: 1 }, superToken);
    const reg = await req("POST", "/auth/register", {
      email, password: "coach-password-1", inviteCode: codes.data.codes[0],
    });
    expect(reg.status).toBe(201);
    const me = await req("GET", "/auth/me", undefined, reg.data.token);
    return { id: me.data.id as string, token: reg.data.token as string };
  }

  async function setStripeFields(id: string, customer: string | null, sub: string | null, status: string | null) {
    const client = createClient({ url: `file:${dbPath}` });
    await client.execute({
      sql: "UPDATE users SET stripe_customer_id = ?, stripe_subscription_id = ?, stripe_subscription_status = ? WHERE id = ?",
      args: [customer, sub, status, id],
    });
    client.close();
  }

  async function getStripeFields(id: string) {
    const client = createClient({ url: `file:${dbPath}` });
    const r = await client.execute({
      sql: "SELECT stripe_customer_id, stripe_subscription_id, stripe_subscription_status FROM users WHERE id = ?",
      args: [id],
    });
    client.close();
    return r.rows[0] as any;
  }

  async function userExists(id: string) {
    const users = await req("GET", "/admin/users", undefined, superToken);
    return users.data.some((u: any) => u.id === id);
  }

  test("checkout: webhook perso (locale canceled, Stripe active) → 409 use_portal e sync, nessun checkout", async () => {
    const coach = await makeCoach("doppio-checkout@test.it");
    await setStripeFields(coach.id, "cus_a", "sub_old", "canceled");
    await withStripeMock(
      (url) => url.includes("/subscriptions?")
        ? jsonRes({ data: [subObj("sub_new", "cus_a", "active", coach.id)], has_more: false })
        : jsonRes({ error: { message: "unexpected" } }, 500),
      async (calls) => {
        const r = await req("POST", "/billing/checkout", {}, coach.token);
        expect(r.status).toBe(409);
        expect(r.data.code).toBe("use_portal");
        expect(calls.some((c) => c.url.includes("/checkout/sessions"))).toBe(false);
        expect(calls[0].url).toContain("customer=cus_a");
        expect(calls[0].url).toContain("status=all");
      },
    );
    const fields = await getStripeFields(coach.id);
    expect(fields.stripe_subscription_id).toBe("sub_new");
    expect(fields.stripe_subscription_status).toBe("active");
  });

  test("checkout: verifica Stripe fallita → 502, nessun checkout alla cieca", async () => {
    const coach = await makeCoach("verifica-fallita@test.it");
    await setStripeFields(coach.id, "cus_b", null, null);
    await withStripeMock(
      () => jsonRes({ error: { message: "boom", code: "api_error" } }, 500),
      async (calls) => {
        const r = await req("POST", "/billing/checkout", {}, coach.token);
        expect(r.status).toBe(502);
        expect(r.data.code).toBe("stripe_verify_failed");
        expect(calls.some((c) => c.url.includes("/checkout/sessions"))).toBe(false);
      },
    );
  });

  test("checkout: locale active stantio ma Stripe canceled → sync e checkout consentito", async () => {
    const coach = await makeCoach("disdetta-webhook-perso@test.it");
    await setStripeFields(coach.id, "cus_c", "sub_c", "active");
    await withStripeMock(
      (url, method) => {
        if (url.includes("/subscriptions?")) {
          return jsonRes({ data: [subObj("sub_c", "cus_c", "canceled", coach.id)], has_more: false });
        }
        if (method === "POST" && url.includes("/checkout/sessions")) {
          return jsonRes({ url: "https://checkout.stripe.test/session" });
        }
        return jsonRes({ error: { message: "unexpected" } }, 500);
      },
      async (calls) => {
        const r = await req("POST", "/billing/checkout", {}, coach.token);
        expect(r.status).toBe(200);
        expect(r.data.url).toContain("checkout.stripe.test");
        expect(calls.filter((c) => c.url.includes("/checkout/sessions")).length).toBe(1);
      },
    );
    expect((await getStripeFields(coach.id)).stripe_subscription_status).toBe("canceled");
  });

  test("checkout: nessun cliente Stripe → crea cliente e checkout senza lista", async () => {
    const coach = await makeCoach("primo-checkout@test.it");
    await withStripeMock(
      (url, method) => {
        if (method === "POST" && url.endsWith("/customers")) return jsonRes({ id: "cus_new" });
        if (method === "POST" && url.includes("/checkout/sessions")) {
          return jsonRes({ url: "https://checkout.stripe.test/session" });
        }
        return jsonRes({ error: { message: "unexpected" } }, 500);
      },
      async (calls) => {
        const r = await req("POST", "/billing/checkout", {}, coach.token);
        expect(r.status).toBe(200);
        expect(calls.some((c) => c.url.includes("/subscriptions?"))).toBe(false);
      },
    );
  });

  test("delete coach con abbonamento attivo: cancella su Stripe, poi elimina", async () => {
    const coach = await makeCoach("delete-attivo@test.it");
    await setStripeFields(coach.id, "cus_d", "sub_d", "active");
    await withStripeMock(
      (url, method) => {
        if (url.includes("/subscriptions?")) {
          return jsonRes({ data: [subObj("sub_d", "cus_d", "active", coach.id)], has_more: false });
        }
        if (method === "DELETE" && url.endsWith("/subscriptions/sub_d")) {
          return jsonRes(subObj("sub_d", "cus_d", "canceled", coach.id));
        }
        return jsonRes({ error: { message: "unexpected" } }, 500);
      },
      async (calls) => {
        const r = await req("DELETE", `/admin/users/${coach.id}`, undefined, adminToken);
        expect(r.status).toBe(200);
        expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/subscriptions/sub_d"))).toBe(true);
      },
    );
    expect(await userExists(coach.id)).toBe(false);
  });

  test("delete coach: cancellazione Stripe fallita → 502 e utente NON eliminato", async () => {
    const coach = await makeCoach("delete-stripe-fallisce@test.it");
    await setStripeFields(coach.id, "cus_e", "sub_e", "active");
    await withStripeMock(
      (url, method) => {
        if (url.includes("/subscriptions?")) {
          return jsonRes({ data: [subObj("sub_e", "cus_e", "active", coach.id)], has_more: false });
        }
        if (method === "DELETE") return jsonRes({ error: { message: "boom", code: "api_error" } }, 500);
        if (method === "GET" && url.endsWith("/subscriptions/sub_e")) {
          return jsonRes(subObj("sub_e", "cus_e", "active", coach.id));
        }
        return jsonRes({ error: { message: "unexpected" } }, 500);
      },
      async () => {
        const r = await req("DELETE", `/admin/users/${coach.id}`, undefined, adminToken);
        expect(r.status).toBe(502);
        expect(r.data.code).toBe("stripe_cancel_failed");
      },
    );
    expect(await userExists(coach.id)).toBe(true);
  });

  test("delete coach: abbonamento inesistente su Stripe (404) → elimina comunque", async () => {
    const coach = await makeCoach("delete-sub-inesistente@test.it");
    await setStripeFields(coach.id, "cus_f", "sub_f", "active");
    await withStripeMock(
      (url, method) => {
        if (url.includes("/subscriptions?")) return jsonRes({ data: [], has_more: false });
        if (method === "DELETE") {
          return jsonRes({ error: { message: "No such subscription", code: "resource_missing" } }, 404);
        }
        return jsonRes({ error: { message: "unexpected" } }, 500);
      },
      async () => {
        const r = await req("DELETE", `/admin/users/${coach.id}`, undefined, adminToken);
        expect(r.status).toBe(200);
      },
    );
    expect(await userExists(coach.id)).toBe(false);
  });

  test("delete coach: solo cliente locale, abbonamento attivo mai sincronizzato → lo cancella", async () => {
    const coach = await makeCoach("delete-webhook-perso@test.it");
    await setStripeFields(coach.id, "cus_g", null, null);
    await withStripeMock(
      (url, method) => {
        if (url.includes("/subscriptions?")) {
          return jsonRes({ data: [subObj("sub_g", "cus_g", "trialing", coach.id)], has_more: false });
        }
        if (method === "DELETE" && url.endsWith("/subscriptions/sub_g")) {
          return jsonRes(subObj("sub_g", "cus_g", "canceled", coach.id));
        }
        return jsonRes({ error: { message: "unexpected" } }, 500);
      },
      async (calls) => {
        const r = await req("DELETE", `/admin/users/${coach.id}`, undefined, adminToken);
        expect(r.status).toBe(200);
        expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/subscriptions/sub_g"))).toBe(true);
      },
    );
    expect(await userExists(coach.id)).toBe(false);
  });

  test("delete coach già canceled su Stripe: nessuna DELETE, elimina", async () => {
    const coach = await makeCoach("delete-gia-canceled@test.it");
    await setStripeFields(coach.id, "cus_i", "sub_i", "canceled");
    await withStripeMock(
      (url) => url.includes("/subscriptions?")
        ? jsonRes({ data: [subObj("sub_i", "cus_i", "canceled", coach.id)], has_more: false })
        : jsonRes({ error: { message: "unexpected" } }, 500),
      async (calls) => {
        const r = await req("DELETE", `/admin/users/${coach.id}`, undefined, adminToken);
        expect(r.status).toBe(200);
        expect(calls.some((c) => c.method === "DELETE")).toBe(false);
      },
    );
    expect(await userExists(coach.id)).toBe(false);
  });

  test("gerarchia: admin non elimina il superadmin e non tocca Stripe", async () => {
    await setStripeFields(superId, "cus_h", "sub_h", "active");
    try {
      await withStripeMock(
        () => jsonRes({ error: { message: "unexpected" } }, 500),
        async (calls) => {
          const r = await req("DELETE", `/admin/users/${superId}`, undefined, adminToken);
          expect(r.status).toBe(403);
          expect(calls.length).toBe(0);
        },
      );
    } finally {
      await setStripeFields(superId, null, null, null);
    }
    expect(await userExists(superId)).toBe(true);
  });
});
