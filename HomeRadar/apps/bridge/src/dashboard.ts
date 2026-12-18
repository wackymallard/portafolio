import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The wall-screen dashboard: the app's web build, served at /app/ to devices
 * on the home network. The files hold no data or keys; a screen pairs with a
 * code from the setup page, and its data comes over the encrypted connection
 * like a phone's.
 */

export const DASHBOARD_PREFIX = "/app";

/** Where the built dashboard is: BRIDGE_WEB_DIR, next to the add-on's bundle, or the app's build folder. */
export function findDashboard(setting?: string): string | null {
  const candidates = setting
    ? [resolve(setting)]
    : [fileURLToPath(new URL("./web", import.meta.url)), fileURLToPath(new URL("../../mobile/dist-web", import.meta.url))];
  return candidates.find((dir) => existsSync(join(dir, "index.html"))) ?? null;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
};

export async function serveDashboard(req: IncomingMessage, res: ServerResponse, dir: string | null, path: string): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "content-type": "text/plain", ...HEADERS }).end("Method not allowed");
    return;
  }
  if (!dir) {
    res
      .writeHead(404, { "content-type": "text/plain; charset=utf-8", ...HEADERS })
      .end("The dashboard isn't built. On the bridge's computer run: pnpm --filter @homeradar/mobile build:dashboard, then restart the bridge.");
    return;
  }
  if (path === DASHBOARD_PREFIX) {
    res.writeHead(302, { location: `${DASHBOARD_PREFIX}/dashboard`, ...HEADERS }).end();
    return;
  }
  let relative: string;
  try {
    relative = decodeURIComponent(path.slice(DASHBOARD_PREFIX.length));
  } catch {
    res.writeHead(400, HEADERS).end();
    return;
  }
  const root = resolve(dir);
  let file = resolve(root, `.${relative}`);
  if (relative.includes("\0") || (file !== root && !file.startsWith(root + sep))) {
    res.writeHead(404, { "content-type": "text/plain", ...HEADERS }).end("Not found");
    return;
  }
  let info = await stat(file).catch(() => null);
  if (info?.isDirectory()) {
    file = join(file, "index.html");
    info = await stat(file).catch(() => null);
  }
  if (!info?.isFile()) {
    // A page of the app (e.g. /app/dashboard): they all load the same index.html.
    if (extname(relative) !== "") {
      res.writeHead(404, { "content-type": "text/plain", ...HEADERS }).end("Not found");
      return;
    }
    file = join(root, "index.html");
  }
  const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
  // Script names change with every build, so they can be kept; pages are checked every time.
  const cache = file.includes(`${sep}_expo${sep}static${sep}`) ? "public, max-age=31536000, immutable" : type.startsWith("text/html") ? "no-cache" : "public, max-age=3600";
  const body = await readFile(file);
  res.writeHead(200, { "content-type": type, "content-length": body.length, "cache-control": cache, ...HEADERS });
  res.end(req.method === "HEAD" ? undefined : body);
}
