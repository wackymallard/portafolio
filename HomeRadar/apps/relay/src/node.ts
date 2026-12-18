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

/**
 * The relay in plain Node, with the same rules as the Cloudflare version.
 * Used by the tests; you could also run it on a machine of your own that is
 * reachable from the internet (put HTTPS in front of it).
 */

interface Room {
  tokenHash: string | null;
  bridge: WebSocket | null;
  phones: Map<string, WebSocket>;
}

export interface NodeRelay {
  /** e.g. http://127.0.0.1:43210 */
  url: string;
  port: number;
  /** Closes the bridge's connection as if the network dropped. */
  dropBridge(relayId: string): void;
  bridgeConnected(relayId: string): boolean;
  phoneCount(relayId: string): number;
  close(): Promise<void>;
}

export async function startNodeRelay(options: { port?: number; host?: string } = {}): Promise<NodeRelay> {
  const rooms = new Map<string, Room>();
  const roomFor = (relayId: string): Room => {
    let room = rooms.get(relayId);
    if (!room) rooms.set(relayId, (room = { tokenHash: null, bridge: null, phones: new Map() }));
    return room;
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
      void hashToken(token).then((hash) => {
        if (room.tokenHash === null) room.tokenHash = hash;
        else if (!sameHash(room.tokenHash, hash)) return socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
        wss.handleUpgrade(req, socket, head, (ws) => {
          bridgeJoining(sockets(room));
          room.phones.clear();
          room.bridge = ws;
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
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (!sockets(room).bridge()) return ws.close(BRIDGE_OFFLINE, "Bridge offline");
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
    close: async () => {
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
