// vessel.site.preview - tiny static preview server for site/dist (run with `bun run preview.ts`).

import { existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize, resolve } from "node:path";

const SITE = import.meta.dir;
const DIST = join(SITE, "dist");
const DIST_REAL = resolve(DIST);
const PORT = Number(process.env.PORT ?? 4173);
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".sh": "text/x-shellscript; charset=utf-8",
};

/** The site-wide block of public/_headers, so a CSP violation shows up here and not in production. */
function productionHeaders(): Record<string, string> {
  const out: Record<string, string> = {};
  let inside = false;
  for (const line of readFileSync(join(SITE, "public", "_headers"), "utf8").split(/\r?\n/)) {
    if (!line.startsWith(" ")) { inside = line.trim() === "/*"; continue; }
    const at = line.indexOf(":");
    if (inside && at > 0) out[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
  }
  return out;
}
const SITE_HEADERS = productionHeaders();

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function resolveTarget(urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const safe = normalize(decoded).replace(/^([/\\])+/, "");
  if (safe.startsWith("..")) return null;
  const candidates = safe === "" || safe === "."
    ? [join(DIST, "index.html")]
    : [join(DIST, safe), join(DIST, safe, "index.html"), join(DIST, `${safe}.html`)];
  for (const candidate of candidates) {
    const full = resolve(candidate);
    if ((full === DIST_REAL || full.startsWith(DIST_REAL + "\\") || full.startsWith(DIST_REAL + "/")) && isFile(full)) {
      return full;
    }
  }
  return null;
}

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/health") return new Response("ok");
    const file = resolveTarget(url.pathname);
    if (!file || !existsSync(file)) {
      const notFound = join(DIST, "404.html");
      return new Response(existsSync(notFound) ? readFileSync(notFound) : "Not found", {
        status: 404,
        headers: { ...SITE_HEADERS, "content-type": "text/html; charset=utf-8" },
      });
    }
    const ext = file.slice(file.lastIndexOf("."));
    const headers: Record<string, string> = {
      "content-type": MIME[ext] ?? "application/octet-stream",
      ...SITE_HEADERS,
    };
    if ([".html", ".md", ".txt", ".css", ".js", ".json"].includes(ext)) headers["cache-control"] = "no-cache";
    else headers["cache-control"] = "public, max-age=300";
    return new Response(Bun.file(file), { headers });
  },
});

console.log(`vessel site preview: http://localhost:${server.port}/ (Ctrl+C to stop)`);
