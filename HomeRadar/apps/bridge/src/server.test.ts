import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { parseServerMessage, PROTOCOL_VERSION, type ServerMessage } from "@homeradar/core";
import { startBridgeServer, type BridgeServer } from "./server";

let server: BridgeServer | null = null;

afterEach(async () => {
  await server?.close();
  server = null;
});

describe("bridge server", () => {
  it("reports health", async () => {
    server = await startBridgeServer({ port: 0, host: "127.0.0.1", bridgeName: "Test", mode: "demo" });
    const res = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, protocol: PROTOCOL_VERSION, mode: "demo", clients: 0 });
    expect((await fetch(`http://127.0.0.1:${server.port}/nope`)).status).toBe(404);
  });

  it("sends hello, config and snapshots over the WebSocket", async () => {
    server = await startBridgeServer({
      port: 0,
      host: "127.0.0.1",
      bridgeName: "Test",
      mode: "demo",
      snapshotIntervalMs: 50,
    });
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    const messages: ServerMessage[] = [];
    await new Promise<void>((resolve, reject) => {
      socket.on("error", reject);
      socket.on("message", (data) => {
        const message = parseServerMessage(String(data));
        if (message) messages.push(message);
        if (messages.filter((m) => m.type === "snapshot").length >= 3) resolve();
      });
    });
    socket.close();
    expect(messages[0]).toMatchObject({ type: "hello", protocol: PROTOCOL_VERSION, bridgeName: "Test", demo: true });
    expect(messages[1]?.type).toBe("config");
    const snapshot = messages.find((m) => m.type === "snapshot");
    expect(snapshot?.type === "snapshot" && snapshot.snapshot.tracks.length).toBeGreaterThan(0);
  });
});
