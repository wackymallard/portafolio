import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  colors,
  DemoConnection,
  encodeMessage,
  PROTOCOL_VERSION,
  sampleHouse,
  type HomeConfig,
  type ServerMessage,
  type Snapshot,
} from "@homeradar/core";
import { WebSocketServer, type WebSocket } from "ws";

export interface BridgeServerOptions {
  port: number;
  host: string;
  bridgeName: string;
  /** Milestone 1 only serves the simulator's sample house. */
  mode: "demo";
  snapshotIntervalMs?: number;
}

export interface BridgeServer {
  port: number;
  close(): Promise<void>;
}

export const BRIDGE_VERSION = "0.1.0";

/**
 * HTTP + WebSocket server.
 *   GET /health  JSON status for monitoring
 *   GET /        status page (becomes the pairing page in milestone 2)
 *   WS  /ws      hello, config, then a snapshot stream
 *
 * Milestone 1 streams the fictional sample house with no authentication.
 * Milestone 2 adds per-device keys, the challenge handshake and encryption
 * before any real Home Assistant data is served.
 */
export async function startBridgeServer(options: BridgeServerOptions): Promise<BridgeServer> {
  const bridgeId = randomUUID();
  const config: HomeConfig = sampleHouse;
  let latest: Snapshot | null = null;

  const http = createServer((req, res) => route(req, res));
  const wss = new WebSocketServer({ server: http, path: "/ws", maxPayload: 64 * 1024 });

  const send = (socket: WebSocket, message: ServerMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(encodeMessage(message));
  };

  wss.on("connection", (socket) => {
    send(socket, {
      type: "hello",
      protocol: PROTOCOL_VERSION,
      bridgeId,
      bridgeName: options.bridgeName,
      demo: true,
    });
    send(socket, { type: "config", config });
    if (latest) send(socket, { type: "snapshot", snapshot: latest });
    // Clients have nothing to say yet; ignore anything they send.
    socket.on("message", () => {});
  });

  const source = new DemoConnection({ config, intervalMs: options.snapshotIntervalMs ?? 500, seed: 42 });
  source.subscribe((event) => {
    if (event.type !== "snapshot") return;
    latest = event.snapshot;
    for (const client of wss.clients) send(client, { type: "snapshot", snapshot: event.snapshot });
  });
  await source.connect();

  function route(req: IncomingMessage, res: ServerResponse) {
    const path = (req.url ?? "/").split("?")[0];
    if (req.method !== "GET") {
      res.writeHead(405).end();
      return;
    }
    if (path === "/health") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(
        JSON.stringify({
          ok: true,
          name: options.bridgeName,
          version: BRIDGE_VERSION,
          protocol: PROTOCOL_VERSION,
          mode: options.mode,
          clients: wss.clients.size,
        }),
      );
      return;
    }
    if (path === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(statusPage(options.bridgeName, wss.clients.size));
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(options.port, options.host, () => resolve());
  });

  return {
    port: (http.address() as AddressInfo).port,
    close: async () => {
      source.disconnect();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function statusPage(name: string, clients: number): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(name)}</title>
<style>
body{margin:0;background:${colors.background};color:${colors.text};font:15px/1.5 system-ui,sans-serif}
main{max-width:560px;margin:0 auto;padding:32px 16px;display:grid;gap:16px}
.card{background:${colors.card};border-radius:16px;padding:16px}
.muted{color:${colors.muted}} h1{margin:0;font-size:24px}
</style></head><body><main>
<h1>${escapeHtml(name)}</h1>
<div class="card"><strong>Demo mode.</strong> <span class="muted">Streaming the fictional sample house to ${clients} connected app${clients === 1 ? "" : "s"}.</span></div>
<div class="card muted">Pairing with a QR code and live data from Home Assistant arrive in the next version.</div>
</main></body></html>`;
}
