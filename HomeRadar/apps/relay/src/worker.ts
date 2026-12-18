import { DurableObject } from "cloudflare:workers";
import {
  BRIDGE_OFFLINE,
  bridgeJoining,
  bridgeLeft,
  fromBridge,
  fromPhone,
  hashToken,
  isBridgeToken,
  newConnId,
  parseRelayPath,
  phoneJoined,
  phoneLeft,
  sameHash,
  type RoomSockets,
} from "./room";

/**
 * HomeRadar relay, deployed to your own free Cloudflare account.
 *
 * - /bridge/<relay id>  your bridge's connection (WebSocket, with its token)
 * - /phone/<relay id>   phones and wall screens away from home (WebSocket)
 * - /app/...            the wall-screen dashboard (static files)
 *
 * Nothing is logged and nothing but the bridge token's hash is stored. See
 * docs/PRIVACY.md for what Cloudflare can see.
 */

interface Env {
  RELAY: DurableObjectNamespace<Relay>;
  ASSETS: Fetcher;
}

interface Attachment {
  role: "bridge" | "phone";
  c?: string;
}

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

function upgradeRequired(): Response {
  return new Response("This address is for HomeRadar's WebSocket connections.", { status: 426, headers: SECURITY_HEADERS });
}

/** One per bridge: passes encrypted messages between the bridge and its phones. */
export class Relay extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alives from the bridge are answered without waking this object up.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private attachment(ws: WebSocket): Attachment | null {
    return (ws.deserializeAttachment() as Attachment | null) ?? null;
  }

  private room(): RoomSockets<WebSocket> {
    const open = (list: WebSocket[]) => list.filter((ws) => ws.readyState === WebSocket.OPEN);
    return {
      bridge: (except) => open(this.ctx.getWebSockets("bridge")).find((ws) => ws !== except) ?? null,
      phone: (connId) => open(this.ctx.getWebSockets(`c:${connId}`))[0] ?? null,
      phones: () => open(this.ctx.getWebSockets("phone")),
      send: (ws, text) => {
        try {
          ws.send(text);
        } catch {
          // Closed meanwhile.
        }
      },
      close: (ws, code, reason) => {
        try {
          ws.close(code, reason);
        } catch {
          // Already closed.
        }
      },
    };
  }

  override async fetch(request: Request): Promise<Response> {
    const route = parseRelayPath(new URL(request.url).pathname);
    if (!route || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return upgradeRequired();
    return route.role === "bridge" ? this.acceptBridge(request) : this.acceptPhone();
  }

  private async acceptBridge(request: Request): Promise<Response> {
    const token = request.headers.get("x-homeradar-token") ?? "";
    if (!isBridgeToken(token)) return new Response("Missing bridge token", { status: 401 });
    const hash = await hashToken(token);
    const stored = await this.ctx.storage.get<string>("bridgeTokenHash");
    // The first bridge to use a relay ID claims it.
    if (stored === undefined) await this.ctx.storage.put("bridgeTokenHash", hash);
    else if (!sameHash(stored, hash)) return new Response("This relay ID belongs to another bridge", { status: 403 });
    bridgeJoining(this.room());
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server, ["bridge"]);
    server.serializeAttachment({ role: "bridge" } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  private acceptPhone(): Response {
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    const room = this.room();
    if (!room.bridge()) {
      // Accept just to say why: the app tells the person the bridge isn't connected.
      server.accept();
      server.close(BRIDGE_OFFLINE, "Bridge offline");
      return new Response(null, { status: 101, webSocket: client });
    }
    const connId = newConnId();
    this.ctx.acceptWebSocket(server, ["phone", `c:${connId}`]);
    server.serializeAttachment({ role: "phone", c: connId } satisfies Attachment);
    const refused = phoneJoined(room, connId);
    if (refused !== null) room.close(server, refused, refused === BRIDGE_OFFLINE ? "Bridge offline" : "Too many connections");
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const who = this.attachment(ws);
    const room = this.room();
    if (typeof message !== "string") return room.close(ws, 1003, "Text only");
    if (who?.role === "bridge") fromBridge(room, message);
    else if (who?.role === "phone" && who.c) fromPhone(room, ws, who.c, message);
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.ended(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // Already closed.
    }
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.ended(ws);
  }

  private ended(ws: WebSocket): void {
    const who = this.attachment(ws);
    const room = this.room();
    if (who?.role === "phone" && who.c) phoneLeft(room, who.c);
    else if (who?.role === "bridge") bridgeLeft(room, ws);
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const route = parseRelayPath(url.pathname);
    if (route) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return upgradeRequired();
      return env.RELAY.get(env.RELAY.idFromName(route.relayId)).fetch(request);
    }
    if (url.pathname.startsWith("/bridge/") || url.pathname.startsWith("/phone/")) return new Response("Not found", { status: 404 });
    if (url.pathname === "/" || url.pathname === "/app") return Response.redirect(new URL("/app/dashboard", url).toString(), 302);
    let response = await env.ASSETS.fetch(request);
    // The dashboard is a single-page app: its routes all load the same page.
    if (response.status === 404 && url.pathname.startsWith("/app/") && !/\.[A-Za-z0-9]+$/.test(url.pathname)) {
      response = await env.ASSETS.fetch(new Request(new URL("/app/", url), request));
    }
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
} satisfies ExportedHandler<Env>;
