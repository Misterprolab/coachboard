import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

// ─── USERS ────────────────────────────────────────────────────────────────────
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  // Username storico dei vecchi account registrati senza email: quando
  // l'utente aggiunge e verifica un'email, lo username resta come secondo
  // accesso sullo stesso account (stesso id, stessi dati).
  username: text("username"),
  passwordHash: text("password_hash").notNull(),
  plainPassword: text("plain_password"), // DEPRECATA: mai più popolata, valori azzerati dalla migrazione
  mustChangePassword: integer("must_change_password", { mode: "boolean" }).default(false),
  tokenVersion: integer("token_version").notNull().default(0),
  role: text("role").notNull().default("coach"), // coach | admin | superadmin
  blocked: integer("blocked", { mode: "boolean" }).default(false),
  name: text("name"),
  // Profilo strutturato (15 dic 2026): nome/cognome/soprannome separati sul
  // server, così il coach li modifica in autonomia da qualsiasi dispositivo
  // (anche invertendoli) e `name` resta il nome visualizzato sincronizzato.
  firstName: text("first_name"),
  lastName: text("last_name"),
  nickname: text("nickname"),
  teamName: text("team_name"),
  logoUrl: text("logo_url"),
  createdAt: integer("created_at").notNull(),
  // Licenza
  subscriptionStatus: text("subscription_status").notNull().default("trial"), // trial | active | expired
  subscriptionExpiry: integer("subscription_expiry"), // Unix ms timestamp
  // Stripe Billing: ID tecnici, mai dati carta. billingOffer viene dal codice
  // invito (standard | aiac | telegram) e decide la promozione applicata dal server.
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  stripeSubscriptionStatus: text("stripe_subscription_status"),
  billingOffer: text("billing_offer").notNull().default("standard"),
  billingCancelAtPeriodEnd: integer("billing_cancel_at_period_end", { mode: "boolean" }).default(false),
  defaultMatchDuration: integer("default_match_duration"), // minuti (es. 80 U19, 90 senior); null = 90
  // Onboarding "Inizia da qui, Mister": stato persistito lato server (Unix ms).
  // completedAt valorizzato = guida finita per sempre; dismissedAt = nascosta
  // manualmente per sempre; librarySeenAt = passo "libreria" completato.
  onboardingCompletedAt: integer("onboarding_completed_at"),
  onboardingDismissedAt: integer("onboarding_dismissed_at"),
  onboardingLibrarySeenAt: integer("onboarding_library_seen_at"),
  // Tutorial di primo accesso (tour delle funzionalità): valorizzato alla
  // prima chiusura (completato o saltato) → non ricompare mai in automatico.
  // La revisione manuale ("Rivedi il tutorial") non lo azzera.
  tutorialSeenAt: integer("tutorial_seen_at"),
  // Tema e personalizzazione: tema app scelto dall'utente (null = mai scelto
  // → default "light" lato client), colori custom e colore squadra (accenti
  // app + PDF). personalizeHintSeenAt: card "Rendi CoachBoard tuo" vista/chiusa.
  themeId: text("theme_id"),
  themeCustomPrimary: text("theme_custom_primary"),
  themeCustomAccent: text("theme_custom_accent"),
  themeUpdatedAt: integer("theme_updated_at"),
  teamColor: text("team_color"),
  personalizeHintSeenAt: integer("personalize_hint_seen_at"),
});

// ─── INVITE CODES ─────────────────────────────────────────────────────────────
export const inviteCodes = sqliteTable("invite_codes", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  createdBy: text("created_by").notNull(),
  usedBy: text("used_by").references(() => users.id),
  usedAt: integer("used_at"),
  createdAt: integer("created_at").notNull(),
  offer: text("offer").notNull().default("standard"), // standard | aiac | telegram
});

// Token di recupero password: nel DB solo l'hash SHA-256, mai il token vero.
// Scadenza breve, uso singolo; i token precedenti vengono invalidati a ogni
// nuova richiesta e dopo un reset riuscito.
export const passwordResetTokens = sqliteTable("password_reset_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedAt: integer("used_at"),
});

// Token di verifica per aggiungere/cambiare l'email di un account esistente
// (vecchi account con solo username): nel DB solo l'hash SHA-256, mai il
// token vero. L'email cambia solo dopo il clic sul link: account e dati
// restano gli stessi, lo username storico resta valido per l'accesso.
export const emailVerificationTokens = sqliteTable("email_verification_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  newEmail: text("new_email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedAt: integer("used_at"),
});

// Esiti invio email (benvenuto/recupero/prova): solo tipo, esito e id Resend.
// Mai destinatario, contenuto o chiave: serve a verificare che l'invio parta.
export const emailEvents = sqliteTable("email_events", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(), // welcome | password_reset | password_changed | test
  status: text("status").notNull(), // sent | failed | not_configured
  providerId: text("provider_id"),
  error: text("error"),
  createdAt: integer("created_at").notNull(),
});

// Eventi webhook Stripe già ricevuti: idempotenza contro i retry di Stripe.
export const stripeEvents = sqliteTable("stripe_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: integer("received_at").notNull(),
  processedAt: integer("processed_at"),
});

// Players / Rosa
export const players = sqliteTable("players", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().default("system-admin"),
  name: text("name").notNull(),
  // Nome/cognome strutturati + ordine di visualizzazione (15 dic 2026):
  // il mister può invertire nome e cognome in autonomia, singolo o tutta
  // la rosa, senza rompere ordinamento per cognome, Comandi e PDF.
  // `name` resta la stringa visualizzata nell'ordine scelto.
  firstName: text("first_name"),
  lastName: text("last_name"),
  nameOrder: text("name_order").notNull().default("first-last"), // first-last | last-first
  number: integer("number"),
  role: text("role").notNull(), // portiere, difensore, centrocampista, attaccante
  subRole: text("sub_role"), // es. CDC, TT, ALA-S, PC, ecc.
  secondaryRole: text("secondary_role"), // ruolo secondario principale
  secondarySubRole: text("secondary_sub_role"), // sottoruolo secondario
  dateOfBirth: text("date_of_birth"), // YYYY-MM-DD
  foot: text("foot"), // destra | sinistra | entrambi
  photoUrl: text("photo_url"),
  notes: text("notes"),
  createdAt: integer("created_at").notNull(),
});

// Exercises / Esercizi
export const exercises = sqliteTable("exercises", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().default("system-admin"),
  name: text("name").notNull(),
  nameEn: text("name_en"),
  category: text("category").notNull(),
  description: text("description").notNull(),
  descriptionEn: text("description_en"),
  duration: integer("duration").notNull(),
  players: integer("players"),
  intensity: text("intensity").notNull(),
  materials: text("materials"),
  primaryObjective: text("primary_objective"),
  secondaryObjectives: text("secondary_objectives"),
  isCustom: integer("is_custom", { mode: "boolean" }).default(false),
  diagramImage: text("diagram_image"),
  createdAt: integer("created_at").notNull(),
});

// Sessions / Sedute
export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().default("system-admin"),
  title: text("title").notNull(),
  date: text("date").notNull(),
  duration: integer("duration"),
  notes: text("notes"),
  createdAt: integer("created_at").notNull(),
});

// Session <-> Exercise join
export const sessionExercises = sqliteTable("session_exercises", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  exerciseId: text("exercise_id").notNull().references(() => exercises.id),
  order: integer("order").notNull(),
  customDuration: integer("custom_duration"),
  notes: text("notes"),
});

// ─── MATCHES / PARTITE ───────────────────────────────────────────────────────

export const matches = sqliteTable("matches", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().default("system-admin"),
  opponent: text("opponent").notNull(),          // nome avversario
  date: text("date").notNull(),                  // YYYY-MM-DD
  time: text("time"),                            // HH:MM
  venue: text("venue"),                          // campo
  homeAway: text("home_away").notNull().default("home"), // home | away | neutral
  competition: text("competition"),              // campionato, coppa, amichevole...
  formation: text("formation"),                  // es. "4-3-3"
  notes: text("notes"),
  meetingTime: text("meeting_time"),             // ora appuntamento convocazione
  meetingPlace: text("meeting_place"),           // luogo appuntamento convocazione
  // Risultato
  goalsFor: integer("goals_for"),
  goalsAgainst: integer("goals_against"),
  matchDuration: integer("match_duration"), // durata gara in minuti (80/90/custom); null = default squadra o 90
  // Sostituzioni come JSON: [{playerOutId,playerInId,minute}]
  substitutions: text("substitutions"),
  // Cartellini/Infortuni come JSON: [{playerId,type,minute,notes}]  type: yellow|red|injury
  cards: text("cards"),
  createdAt: integer("created_at").notNull(),
});

// Convocati per partita
export const matchConvocations = sqliteTable("match_convocations", {
  id: text("id").primaryKey(),
  matchId: text("match_id").notNull().references(() => matches.id, { onDelete: "cascade" }),
  playerId: text("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  jerseyNumber: integer("jersey_number"), // numero maglia scelto per questa partita
  rating: real("rating"), // valutazione post-partita 1-10
});

// Formazione titolare
export const matchLineup = sqliteTable("match_lineup", {
  id: text("id").primaryKey(),
  matchId: text("match_id").notNull().references(() => matches.id, { onDelete: "cascade" }),
  playerId: text("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  positionRole: text("position_role"),   // ruolo in campo es. "DC", "TT", "CC", "AT"
  roleManual: integer("role_manual", { mode: "boolean" }).default(false), // true = ruolo scelto a mano dal mister (vince sulla derivazione automatica dalla posizione)
  jerseyNumber: integer("jersey_number"),
  isCaptain: integer("is_captain", { mode: "boolean" }).default(false),
  isViceCaptain: integer("is_vice_captain", { mode: "boolean" }).default(false),
  // Calci piazzati
  isFreekickTaker: integer("is_freekick_taker", { mode: "boolean" }).default(false),
  isCornerTaker: integer("is_corner_taker", { mode: "boolean" }).default(false),
  isPenaltyTaker: integer("is_penalty_taker", { mode: "boolean" }).default(false),
  isWallPlayer: integer("is_wall_player", { mode: "boolean" }).default(false),
  // Ordine di selezione per gli specialisti (1°, 2°, 3° ...) — persistito per non perdersi tra sessioni
  wallOrder: integer("wall_order"),
  cornerOrder: integer("corner_order"),
  freekickOrder: integer("freekick_order"),
  penaltyOrder: integer("penalty_order"),
  // Posizione sul campo (0-1 coords per il campo visivo)
  posX: real("pos_x"),
  posY: real("pos_y"),
  order: integer("order").notNull().default(0),
});

// Marcatori
export const matchGoals = sqliteTable("match_goals", {
  id: text("id").primaryKey(),
  matchId: text("match_id").notNull().references(() => matches.id, { onDelete: "cascade" }),
  playerId: text("player_id").references(() => players.id, { onDelete: "set null" }),
  assistPlayerId: text("assist_player_id").references(() => players.id, { onDelete: "set null" }),
  minute: integer("minute"),
  type: text("type").notNull().default("goal"), // goal | autogoal | rigore
  notes: text("notes"),
});

// ─── SCHEMI TATTICI (server-side, sincronizzati tra dispositivi) ─────────────
export const tacticalSchemes = sqliteTable("tactical_schemes", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  clientId: text("client_id"), // id locale pre-migrazione, per dedupe in import
  name: text("name").notNull(),
  formation: text("formation"),
  fieldType: text("field_type").notNull().default("full"), // full | half | threequarter
  favorite: integer("favorite", { mode: "boolean" }).default(false),
  category: text("category"),
  data: text("data").notNull(), // JSON: { players, lines, fieldTexts, fieldW, fieldH }
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

// ─── ESERCITAZIONI PREFERITE (per utente) ─────────────────────────────────────
export const exerciseFavorites = sqliteTable("exercise_favorites", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  exerciseId: text("exercise_id").notNull().references(() => exercises.id, { onDelete: "cascade" }),
  createdAt: integer("created_at").notNull(),
});

// ─── FASE 3: PRESENZE ALLENAMENTO ─────────────────────────────────────────────
export const sessionAttendance = sqliteTable("session_attendance", {
  id: text("id").primaryKey(),
  sessionId: text("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  playerId: text("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("present"), // present | absent | excused
  updatedAt: integer("updated_at").notNull(),
});

// ─── FASE 3: COMANDI PARTITA (assegnazioni calci piazzati) ────────────────────
// Una riga per partita: assignments = JSON { rowKey: [playerId, ...] },
// rowNotes = JSON { rowKey: "nota" }, matchNotes = note partita libere.
export const matchComandi = sqliteTable("match_comandi", {
  id: text("id").primaryKey(),
  matchId: text("match_id").notNull().references(() => matches.id, { onDelete: "cascade" }),
  assignments: text("assignments").notNull().default("{}"),
  rowNotes: text("row_notes").notNull().default("{}"),
  matchNotes: text("match_notes"),
  updatedAt: integer("updated_at").notNull(),
});

// ─── COMANDI PARTITA PERSONALIZZATI: struttura per allenatore ────────────────
// Una riga per utente (user_id UNIQUE): structure = JSON della struttura
// Comandi Partita scelta dal coach (sezioni/compiti). Assenza di riga =
// struttura predefinita (quella di Giacomo, COMANDI_STRUCTURE lato API).
export const comandiTemplates = sqliteTable("comandi_templates", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  structure: text("structure").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
