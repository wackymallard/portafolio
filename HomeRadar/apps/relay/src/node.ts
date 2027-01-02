import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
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
import {
  PLAN_REQUIRED,
  admitBridge,
  nextCheckAt,
  phoneCloseCode,
  planMessage,
  recheckPlan,
  type PlanCheckOptions,
  type PlanStorage,
  type RoomPlan,
} from "./plans";

/**
 * The relay in plain Node, with the same rules as the Cloudflare version.
 * Used by the tests; you could also run it on a machine of your own that is
 * reachable from the internet (put HTTPS in front of it).
 */

interface Room {
  tokenHash: string | null;
  bridge: WebSocket | null;
  phones: Map<string, WebSocket>;
  plan: RoomPlan | null;
  checkTimer: NodeJS.Timeout | null;
}

export interface NodeRelay {
  /** e.g. http://127.0.0.1:43210 */
  url: string;
  port: number;
  /** Closes the bridge's connection as if the network dropped. */
  dropBridge(relayId: string): void;
  bridgeConnected(relayId: string): boolean;
  phoneCount(relayId: string): number;
  /** Plan checks: what the relay last heard from RevenueCat for this room. */
  plan(relayId: string): RoomPlan | null;
  /** Plan checks: look again now, as the timer would. */
  recheck(relayId: string): Promise<void>;
  close(): Promise<void>;
}

export interface NodeRelayOptions {
  port?: number;
  host?: string;
  /** Check plans with RevenueCat, like the shared relay (see plans.ts). */
  plans?: PlanCheckOptions;
}

export async function startNodeRelay(options: NodeRelayOptions = {}): Promise<NodeRelay> {
  const rooms = new Map<string, Room>();
  const plans: PlanCheckOptions = options.plans ?? { secret: null };
  const roomFor = (relayId: string): Room => {
    let room = rooms.get(relayId);
    if (!room) rooms.set(relayId, (room = { tokenHash: null, bridge: null, phones: new Map(), plan: null, checkTimer: null }));
    return room;
  };
  const storage = (room: Room): PlanStorage => ({
    get: async () => room.plan,
    put: async (plan) => {
      room.plan = plan;
    },
  });
  const schedule = (room: Room, at: number) => {
    if (room.checkTimer) clearTimeout(room.checkTimer);
    room.checkTimer = setTimeout(() => void recheck(room), Math.max(0, Math.min(at - Date.now(), 2 ** 31 - 1)));
    room.checkTimer.unref();
  };
  /** The Durable Object's alarm, in Node. */
  const recheck = async (room: Room) => {
    const bridge = sockets(room).bridge();
    if (!bridge) return;
    const result = await recheckPlan(plans, storage(room));
    if (!result) return schedule(room, Date.now() + 60 * 60_000);
    sockets(room).send(bridge, planMessage(result.plan));
    if (result.active) return schedule(room, nextCheckAt(result.plan));
    for (const phone of sockets(room).phones()) phone.close(PLAN_REQUIRED, "Plan required");
    bridge.close(PLAN_REQUIRED, "Plan required");
  };
  const sockets = (room: Room): RoomSockets<WebSocket> => ({
    bridge: (except) => (room.bridge && room.bridge !== except && room.bridge.readyState === room.bridge.OPEN ? room.bridge : null),
    phone: (connId) => room.phones.get(connId) ?? null,
    phones: () => [...room.phones.values()],
    send: (ws, text) => {
      if (ws.readyState === ws.OPEN) ws.send(text);
    },
    close: (ws, code, reason) => ws.close(code, reason),
  });

  const server = createServer((_req, res) => {
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4_000_000 });

  server.on("upgrade", (req: IncomingMessage, socket, head) => {
    const route = parseRelayPath(new URL(req.url ?? "/", "http://relay").pathname);
    if (!route) return socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
    const room = roomFor(route.relayId);
    if (route.role === "bridge") {
      const token = String(req.headers["x-homeradar-token"] ?? "");
      if (!isBridgeToken(token)) return socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
      void hashToken(token).then(async (hash) => {
        if (room.tokenHash !== null && !sameHash(room.tokenHash, hash)) return socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
        const admission = await admitBridge(plans, storage(room), token);
        if (!admission.ok) {
          const reason = admission.status === 402 ? "Payment Required" : "Service Unavailable";
          return socket.end(`HTTP/1.1 ${admission.status} ${reason}\r\nContent-Type: text/plain\r\n\r\n${admission.message}`);
        }
        room.tokenHash ??= hash;
        wss.handleUpgrade(req, socket, head, (ws) => {
          bridgeJoining(sockets(room));
          room.phones.clear();
          room.bridge = ws;
          if (admission.plan) {
            ws.send(planMessage(admission.plan));
            schedule(room, nextCheckAt(admission.plan));
          }
          ws.on("message", (data, isBinary) => {
            if (isBinary) return ws.close(1003, "Text only");
            const text = data.toString();
            if (text === "ping") return ws.send("pong");
            fromBridge(sockets(room), text);
          });
          ws.on("close", () => {
            bridgeLeft(sockets(room), ws);
            if (room.bridge === ws) room.bridge = null;
          });
          ws.on("error", () => ws.terminate());
        });
      });
      return;
    }
    wss.handleUpgrade(req, socket, head, async (ws) => {
      if (!sockets(room).bridge()) {
        const code = await phoneCloseCode(plans, storage(room), BRIDGE_OFFLINE);
        return ws.close(code, code === PLAN_REQUIRED ? "Plan required" : "Bridge offline");
      }
      const connId = newConnId();
      room.phones.set(connId, ws);
      const refused = phoneJoined(sockets(room), connId);
      if (refused !== null) {
        room.phones.delete(connId);
        return ws.close(refused, "Refused");
      }
      ws.on("message", (data, isBinary) => {
        if (isBinary) return ws.close(1003, "Text only");
        fromPhone(sockets(room), ws, connId, data.toString());
      });
      ws.on("close", () => {
        if (room.phones.get(connId) !== ws) return;
        room.phones.delete(connId);
        phoneLeft(sockets(room), connId);
      });
      ws.on("error", () => ws.terminate());
    });
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, options.host ?? "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    dropBridge: (relayId) => rooms.get(relayId)?.bridge?.terminate(),
    bridgeConnected: (relayId) => Boolean(rooms.get(relayId)?.bridge),
    phoneCount: (relayId) => rooms.get(relayId)?.phones.size ?? 0,
    plan: (relayId) => rooms.get(relayId)?.plan ?? null,
    recheck: async (relayId) => {
      const room = rooms.get(relayId);
      if (room) await recheck(room);
    },
    close: async () => {
      for (const room of rooms.values()) if (room.checkTimer) clearTimeout(room.checkTimer);
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
