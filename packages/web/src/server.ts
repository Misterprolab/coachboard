import app from "./api";

const portArgIdx = process.argv.indexOf("--port");
const portFromArg = portArgIdx !== -1 ? process.argv[portArgIdx + 1] : undefined;
const port = Number(portFromArg ?? process.env.PORT ?? 3000);
const distDir = `${import.meta.dir}/../expo-dist`;
const indexPath = `${distDir}/index.html`;

// ─── Performance (13 dic 2026): compressione gzip + cache degli asset ───────
// Il bundle dell'app è ~7,6 MB: servito senza compressione né cache costava
// secondi su rete mobile e banda a ogni visita. Ora:
// - gzip (in memoria, calcolato una volta per file): ~1,5 MB al primo carico
// - asset con hash nel nome (immutabili per costruzione): cache 1 anno
// - index.html: no-store, così ogni deploy è subito visibile e una PWA
//   ripresa non può riusare una shell vecchia con bundle superato
// Nessun cambiamento di comportamento: stessi file, stessi contenuti.
const COMPRESSIBLE = /\.(js|css|html|json|svg|txt|map)$/i;
const HASHED_ASSET = /[.-][0-9a-f]{16,}\.[a-z0-9]+$/i;
const gzipCache = new Map<string, { size: number; body: Uint8Array }>();

function cacheControlFor(pathname: string): string {
  if (pathname === "/" || pathname.endsWith(".html")) return "no-store";
  if (HASHED_ASSET.test(pathname)) return "public, max-age=31536000, immutable";
  // Asset senza hash (icone, metadata): rivalidare sempre, niente versioni
  // vecchie servite dalla cache per un'ora dopo un deploy.
  return "no-cache";
}

async function staticResponse(request: Request, filePath: string, pathname: string) {
  const file = Bun.file(filePath);
  if (!(await file.exists())) return null;

  const headers: Record<string, string> = {
    "Cache-Control": cacheControlFor(pathname),
    Vary: "Accept-Encoding",
  };
  if (file.type) headers["Content-Type"] = file.type;

  const acceptsGzip = (request.headers.get("accept-encoding") ?? "").includes("gzip");
  if (acceptsGzip && COMPRESSIBLE.test(filePath) && file.size > 1024) {
    let cached = gzipCache.get(filePath);
    if (!cached || cached.size !== file.size) {
      const raw = new Uint8Array(await file.arrayBuffer());
      cached = { size: file.size, body: Bun.gzipSync(raw) };
      gzipCache.set(filePath, cached);
    }
    headers["Content-Encoding"] = "gzip";
    headers["Content-Length"] = String(cached.body.byteLength);
    return new Response(cached.body, { headers });
  }

  headers["Content-Length"] = String(file.size);
  return new Response(file, { headers });
}

const server = Bun.serve({
  port,
  hostname: "0.0.0.0",
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api")) {
      return app.fetch(request);
    }

    const filePath = getStaticFilePath(url.pathname);
    const staticRes = await staticResponse(request, filePath, url.pathname);
    if (staticRes) return staticRes;

    const indexRes = await staticResponse(request, indexPath, "/index.html");
    if (indexRes) return indexRes;

    return new Response("Build output not found. Run `bun run build` first.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  },
});

console.log(`Web server listening on http://localhost:${server.port}`);

function getStaticFilePath(pathname: string) {
  const cleanPath = decodeURIComponent(pathname)
    .replace(/^\/+/, "")
    .replaceAll("..", "");

  return cleanPath ? `${distDir}/${cleanPath}` : indexPath;
}
