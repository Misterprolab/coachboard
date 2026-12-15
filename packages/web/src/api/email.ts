// ─── Email ufficiale CoachBoard via Resend ───────────────────────────────────
// La chiave vive solo in Render (RESEND_API_KEY): mai nel codice, mai nei log.
// Se la chiave manca o Resend non risponde, le funzioni restituiscono un esito
// negativo senza lanciare eccezioni: registrazione e recupero non devono mai
// rompersi per colpa dell'email.

export type EmailKind = "welcome" | "password_reset" | "password_changed" | "email_verification" | "email_changed" | "test";

export type EmailResult = {
  sent: boolean;
  configured: boolean;
  providerId: string | null;
  error: string | null;
};

const APP_URL = "https://app.misterprolab.it";
const SITE_URL = "https://misterprolab.it";
const DEFAULT_FROM = "CoachBoard MisterProLab <coachboard@misterprolab.it>";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function emailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? "";
  const from = process.env.EMAIL_FROM?.trim() || DEFAULT_FROM;
  return {
    configured: apiKey.length > 0,
    apiKey,
    from,
    // Solo il dominio del mittente: la diagnostica non deve esporre segreti.
    fromDomain: from.match(/@([a-z0-9.-]+)/i)?.[1]?.toLowerCase() ?? null,
  };
}

export function emailDiagnostic() {
  const config = emailConfig();
  return {
    configured: config.configured,
    provider: "resend",
    fromDomain: config.fromDomain,
  };
}

type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
  kind?: EmailKind;
};

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const config = emailConfig();
  if (!config.configured) {
    return { sent: false, configured: false, providerId: null, error: "not_configured" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: config.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
        // Header transazionali onesti: niente risposte automatiche innescate
        // dalle nostre email di servizio. Categoria per le statistiche Resend.
        headers: { "X-Auto-Response-Suppress": "All" },
        ...(message.kind
          ? { tags: [{ name: "category", value: message.kind }] }
          : {}),
      }),
      signal: controller.signal,
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Solo categoria/stato: mai chiave, destinatario o corpo nei log.
      console.error(`[CoachBoard Email] Resend ha rifiutato l'invio (HTTP ${res.status}).`);
      return {
        sent: false,
        configured: true,
        providerId: null,
        error: `resend_http_${res.status}`,
      };
    }
    return {
      sent: true,
      configured: true,
      providerId: typeof data?.id === "string" ? data.id : null,
      error: null,
    };
  } catch (err: any) {
    console.error("[CoachBoard Email] Invio non riuscito:", err?.name === "AbortError" ? "timeout" : "errore di rete");
    return {
      sent: false,
      configured: true,
      providerId: null,
      error: err?.name === "AbortError" ? "timeout" : "network_error",
    };
  } finally {
    clearTimeout(timer);
  }
}

function layout(title: string, bodyHtml: string, reason?: string): string {
  return `<!doctype html>
<html lang="it">
  <body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#17251b">
    <div style="max-width:560px;margin:0 auto;padding:28px 18px">
      <div style="background:#0d1f13;border-radius:16px 16px 0 0;padding:24px">
        <div style="color:#d4af37;font-size:13px;font-weight:700;letter-spacing:1px">MISTERPROLAB</div>
        <div style="color:#ffffff;font-size:28px;font-weight:800;margin-top:4px">CoachBoard</div>
      </div>
      <div style="background:#ffffff;border:1px solid #dce5de;border-top:0;border-radius:0 0 16px 16px;padding:26px 24px">
        <h1 style="font-size:22px;line-height:1.25;margin:0 0 16px">${escapeHtml(title)}</h1>
        ${bodyHtml}
        <p style="font-size:13px;line-height:1.55;color:#647067;margin:24px 0 0">
          ${reason ? `${escapeHtml(reason)}<br>` : ""}
          MisterProLab — Allenare i dilettanti come professionisti.<br>
          <a href="${SITE_URL}" style="color:#1a8a4a">misterprolab.it</a> · Email automatica di CoachBoard, non serve rispondere.
        </p>
      </div>
    </div>
  </body>
</html>`;
}

function button(url: string, label: string): string {
  return `<p style="margin:22px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1a8a4a;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:10px">${escapeHtml(label)}</a></p>`;
}

export function welcomeEmail(trialExpiry: number | null) {
  const expiryText = trialExpiry
    ? new Intl.DateTimeFormat("it-IT", {
        timeZone: "Europe/Rome",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date(trialExpiry))
    : null;
  const trialLine = expiryText
    ? `La tua prova gratuita di 15 giorni è attiva fino al ${expiryText}.`
    : "Il tuo account CoachBoard è attivo.";
  const subject = "Benvenuto in CoachBoard, Mister";
  const text = [
    "Benvenuto in CoachBoard, Mister.",
    "",
    trialLine,
    "",
    `Apri CoachBoard: ${APP_URL}`,
    "",
    "Usala come un'app:",
    "iPhone con Safari: Condividi, poi Aggiungi alla schermata Home.",
    "Android con Chrome: menu, poi Installa app o Aggiungi a schermata Home.",
    "",
    "Da dove partire: crea la rosa, prepara la prima seduta con le esercitazioni e inserisci la prossima partita.",
    "",
    "Serve aiuto? Scrivici su Instagram a @misterprolab oppure nel gruppo Telegram MisterProLab.",
    "",
    "Ricevi questa email perché hai creato un account CoachBoard con questo indirizzo.",
    "MisterProLab — Allenare i dilettanti come professionisti · misterprolab.it",
  ].join("\n");
  const html = layout(
    "Benvenuto in CoachBoard, Mister",
    `<p style="font-size:16px;line-height:1.6;margin:0">${escapeHtml(trialLine)}</p>
     ${button(APP_URL, "Apri CoachBoard")}
     <p style="font-size:15px;line-height:1.6;margin:0 0 12px"><strong>Usala come un'app</strong><br>
     iPhone con Safari: Condividi, poi «Aggiungi alla schermata Home».<br>
     Android con Chrome: menu, poi «Installa app» o «Aggiungi a schermata Home».</p>
     <p style="font-size:15px;line-height:1.6;margin:0 0 12px"><strong>Da dove partire</strong><br>
     Crea la rosa, prepara la prima seduta con le esercitazioni e inserisci la prossima partita.</p>
     <p style="font-size:15px;line-height:1.6;margin:0">Serve aiuto? Scrivici su Instagram a <strong>@misterprolab</strong> oppure nel gruppo Telegram MisterProLab.</p>`,
    "Ricevi questa email perché hai creato un account CoachBoard con questo indirizzo.",
  );
  return { subject, text, html };
}

export function passwordResetEmail(resetUrl: string) {
  const subject = "Reimposta la password di CoachBoard";
  const text = [
    "Hai chiesto di reimpostare la password del tuo account CoachBoard.",
    "",
    `Scegli una nuova password entro 60 minuti: ${resetUrl}`,
    "",
    "Il link vale una sola volta. Se non hai fatto tu la richiesta, ignora questa email: la tua password resta invariata.",
    "",
    "Ricevi questa email perché è stato chiesto il recupero password per questo account CoachBoard.",
    "MisterProLab — CoachBoard · misterprolab.it",
  ].join("\n");
  const html = layout(
    "Reimposta la password",
    `<p style="font-size:16px;line-height:1.6;margin:0">Hai chiesto di reimpostare la password del tuo account CoachBoard. Il link vale <strong>60 minuti</strong> e può essere usato una sola volta.</p>
     ${button(resetUrl, "Scegli una nuova password")}
     <p style="font-size:14px;line-height:1.6;color:#4c5a50;margin:0">Se non hai fatto tu la richiesta, ignora questa email: la tua password resta invariata.</p>`,
    "Ricevi questa email perché è stato chiesto il recupero password per questo account CoachBoard.",
  );
  return { subject, text, html };
}

export function passwordChangedEmail() {
  const subject = "Password CoachBoard aggiornata";
  const text = [
    "La password del tuo account CoachBoard è stata aggiornata.",
    "",
    `Accedi a CoachBoard: ${APP_URL}/login`,
    "",
    "Se non sei stato tu, contatta subito MisterProLab su Instagram a @misterprolab.",
    "",
    "Ricevi questa email perché la password del tuo account CoachBoard è stata modificata.",
    "MisterProLab — CoachBoard · misterprolab.it",
  ].join("\n");
  const html = layout(
    "Password aggiornata",
    `<p style="font-size:16px;line-height:1.6;margin:0">La password del tuo account CoachBoard è stata aggiornata.</p>
     ${button(`${APP_URL}/login`, "Accedi a CoachBoard")}
     <p style="font-size:14px;line-height:1.6;color:#4c5a50;margin:0">Se non sei stato tu, contatta subito MisterProLab su Instagram a <strong>@misterprolab</strong>.</p>`,
    "Ricevi questa email perché la password del tuo account CoachBoard è stata modificata.",
  );
  return { subject, text, html };
}

export function verifyEmailEmail(verifyUrl: string, username: string | null) {
  const subject = "Verifica l'email del tuo account CoachBoard";
  const usernameLine = username
    ? `Il tuo account resta lo stesso, con tutti i tuoi dati: potrai accedere sia con questa email sia con il tuo username ${username}.`
    : "Il tuo account resta lo stesso, con tutti i tuoi dati.";
  const text = [
    "Hai chiesto di collegare questa email al tuo account CoachBoard.",
    "",
    `Conferma entro 60 minuti: ${verifyUrl}`,
    "",
    usernameLine,
    "Da quel momento potrai recuperare la password da solo con il link via email, senza scrivere all'assistenza.",
    "",
    "Il link vale una sola volta. Se non hai fatto tu la richiesta, ignora questa email: il tuo account resta invariato.",
    "",
    "Ricevi questa email perché è stato chiesto di collegare questo indirizzo a un account CoachBoard.",
    "MisterProLab — CoachBoard · misterprolab.it",
  ].join("\n");
  const html = layout(
    "Verifica la tua email",
    `<p style="font-size:16px;line-height:1.6;margin:0">Hai chiesto di collegare questa email al tuo account CoachBoard. Il link vale <strong>60 minuti</strong> e può essere usato una sola volta.</p>
     ${button(verifyUrl, "Collega questa email")}
     <p style="font-size:15px;line-height:1.6;margin:0 0 12px">${escapeHtml(usernameLine)}</p>
     <p style="font-size:15px;line-height:1.6;margin:0 0 12px">Da quel momento potrai recuperare la password da solo con il link via email, senza scrivere all'assistenza.</p>
     <p style="font-size:14px;line-height:1.6;color:#4c5a50;margin:0">Se non hai fatto tu la richiesta, ignora questa email: il tuo account resta invariato.</p>`,
    "Ricevi questa email perché è stato chiesto di collegare questo indirizzo a un account CoachBoard.",
  );
  return { subject, text, html };
}

export function emailChangedEmail(newEmail: string, username: string | null) {
  const subject = "Email CoachBoard collegata";
  const loginLine = username
    ? `Ora puoi accedere a CoachBoard con questa email oppure con il tuo username ${username}: account e dati sono gli stessi di prima.`
    : "Ora puoi accedere a CoachBoard con questa email: account e dati sono gli stessi di prima.";
  const text = [
    `L'email ${newEmail} è ora collegata al tuo account CoachBoard.`,
    "",
    loginLine,
    `Accedi a CoachBoard: ${APP_URL}/login`,
    "",
    "Se dimentichi la password, dalla schermata di accesso puoi chiedere il link di recupero via email.",
    "",
    "Se non sei stato tu, contatta subito MisterProLab su Instagram a @misterprolab.",
    "",
    "Ricevi questa email perché l'email del tuo account CoachBoard è stata collegata o aggiornata.",
    "MisterProLab — CoachBoard · misterprolab.it",
  ].join("\n");
  const html = layout(
    "Email collegata",
    `<p style="font-size:16px;line-height:1.6;margin:0">L'email <strong>${escapeHtml(newEmail)}</strong> è ora collegata al tuo account CoachBoard.</p>
     <p style="font-size:15px;line-height:1.6;margin:12px 0 0">${escapeHtml(loginLine)}</p>
     ${button(`${APP_URL}/login`, "Accedi a CoachBoard")}
     <p style="font-size:14px;line-height:1.6;color:#4c5a50;margin:0">Se non sei stato tu, contatta subito MisterProLab su Instagram a <strong>@misterprolab</strong>.</p>`,
    "Ricevi questa email perché l'email del tuo account CoachBoard è stata collegata o aggiornata.",
  );
  return { subject, text, html };
}

export function testEmail() {
  const subject = "Email ufficiale CoachBoard attiva";
  const text = [
    "Questa è un'email di prova inviata da CoachBoard tramite il dominio misterprolab.it.",
    "",
    "Se la stai leggendo, l'invio ufficiale MisterProLab funziona.",
  ].join("\n");
  const html = layout(
    "Email ufficiale attiva",
    `<p style="font-size:16px;line-height:1.6;margin:0">Questa è un'email di prova inviata da CoachBoard tramite il dominio <strong>misterprolab.it</strong>.</p>
     <p style="font-size:15px;line-height:1.6;margin:14px 0 0">Se la stai leggendo, l'invio ufficiale MisterProLab funziona.</p>`,
  );
  return { subject, text, html };
}
