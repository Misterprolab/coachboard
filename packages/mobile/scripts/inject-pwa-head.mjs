// Inietta nell'index.html esportato i tag per l'icona sulla schermata Home
// (iOS: apple-touch-icon; Android/Chrome: manifest). L'export Expo li perde:
// senza, i telefoni usano una miniatura della pagina come icona.
// Idempotente: rieseguirlo non duplica i tag.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const indexPath = join(dirname(fileURLToPath(import.meta.url)), "../../web/expo-dist/index.html");
let html = readFileSync(indexPath, "utf8");

const TAGS = [
  '<link rel="manifest" href="/manifest.json" />',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
  '<link rel="apple-touch-icon" sizes="167x167" href="/icon-167.png" />',
  '<link rel="apple-touch-icon" sizes="152x152" href="/icon-152.png" />',
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
  '<meta name="apple-mobile-web-app-title" content="CoachBoard" />',
  '<meta name="mobile-web-app-capable" content="yes" />',
];

const missing = TAGS.filter((tag) => !html.includes(tag));
if (missing.length > 0) {
  if (!html.includes("</head>")) throw new Error("index.html senza </head>: iniezione PWA impossibile");
  html = html.replace("</head>", `${missing.join("\n")}</head>`);
  writeFileSync(indexPath, html);
}
console.log(`PWA head: ${missing.length} tag iniettati in expo-dist/index.html`);
