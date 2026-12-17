import { mkdtemp, rm, stat } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  LocalBridgeConnection,
  addRectRoom,
  createEmptyFloor,
  parsePairingLink,
  type ConnectionEvent,
  type Floor,
  type Snapshot,
} from "@homeradar/core";
import { adminAllowed } from "./admin";
import { HomeAssistantClient } from "./ha/client";
import { startBridgeServer, type BridgeServer } from "./server";
import { BridgeStore, PAIRING_TTL_MS, STORE_FILE } from "./store";
import { startFakeHomeAssistant, type FakeHomeAssistant } from "./testing/fakeHomeAssistant";

const waitFor = async (check: () => boolean, ms = 4_000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("Timed out waiting");
    await new Promise((r) => setTimeout(r, 15));
  }
};

interface HttpResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function http(port: number, path: string, options: { method?: string; host?: string; form?: Record<string, string> } = {}): Promise<HttpResult> {
  const body = options.form ? new URLSearchParams(options.form).toString() : undefined;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: options.method ?? (body ? "POST" : "GET"),
        headers: {
          host: options.host ?? `localhost:${port}`,
          ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {}),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c: Buffer) => (data += c.toString()));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: data }));
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

const unescapeHtml = (s: string) => s.replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)));
const csrfFrom = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";

const random = (n: number) => {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
};

function plan(): Floor[] {
  let floor = { ...createEmptyFloor("main", "Main", 0), widthMm: 10000, heightMm: 8000 };
  floor = addRectRoom(floor, { x: 0, y: 0, width: 4000, height: 4000 }, "Kitchen").floor;
  floor = addRectRoom(floor, { x: 4000, y: 0, width: 6000, height: 4000 }, "Living room").floor;
  return [floor];
}

describe("adminAllowed", () => {
  it("allows only this computer, with a localhost Host header", () => {
    expect(adminAllowed("127.0.0.1", "localhost:8099", false)).toBe(true);
    expect(adminAllowed("::1", "[::1]:8099", false)).toBe(true);
    expect(adminAllowed("::ffff:127.0.0.1", "127.0.0.1:8099", false)).toBe(true);
    expect(adminAllowed("192.168.1.30", "192.168.1.20:8099", false)).toBe(false);
    // DNS rebinding: loopback connection but a foreign Host header.
    expect(adminAllowed("127.0.0.1", "evil.example:8099", false)).toBe(false);
    expect(adminAllowed("127.0.0.1", undefined, false)).toBe(false);
    // Home Assistant's ingress proxy, only when running as an add-on.
    expect(adminAllowed("172.30.32.2", "whatever", true)).toBe(true);
    expect(adminAllowed("172.30.32.2", "whatever", false)).toBe(false);
  });
});

describe("BridgeStore", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-store-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("keeps its id and data, readable by the owner only", async () => {
    const store = await BridgeStore.open(dir);
    await store.addPerson("Juan", "sensor.juan_phone_area");
    const reopened = await BridgeStore.open(dir);
    expect(reopened.bridgeId).toBe(store.bridgeId);
    expect(reopened.people.map((p) => p.name)).toEqual(["Juan"]);
    expect((await stat(join(dir, STORE_FILE))).mode & 0o777).toBe(0o600);
  });

  it("refuses duplicates and bad input", async () => {
    const store = await BridgeStore.open(dir);
    await store.addPerson("Juan", "sensor.juan_phone_area");
    await expect(store.addPerson("Again", "sensor.juan_phone_area")).rejects.toThrow(/already/);
    await expect(store.addPerson(" ", "sensor.x_area")).rejects.toThrow(/name/);
    await expect(store.addPerson("X", "light.kitchen; rm")).rejects.toThrow(/entity/);
  });

  it("expires pairing codes nobody scanned", async () => {
    const store = await BridgeStore.open(dir);
    const device = await store.createDevice(1_000);
    expect(store.findDevice(device.id, 1_000 + PAIRING_TTL_MS - 1)).toBeDefined();
    expect(store.findDevice(device.id, 1_000 + PAIRING_TTL_MS)).toBeUndefined();
    await store.markSeen(device.id, 2_000);
    expect(store.findDevice(device.id, 1_000 + PAIRING_TTL_MS * 10)).toBeDefined();
  });
});

describe("bridge server", () => {
  let dir: string;
  let ha: FakeHomeAssistant;
  let client: HomeAssistantClient;
  let server: BridgeServer;
  let store: BridgeStore;
  const connections: LocalBridgeConnection[] = [];

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-bridge-"));
    ha = await startFakeHomeAssistant({
      token: "token",
      states: {
        "sensor.juan_phone_area": { state: "Kitchen", attributes: { friendly_name: "Juan Phone Area" } },
        "sensor.kitchen_radar_target_1_x": { state: "350" },
        "sensor.kitchen_radar_target_1_y": { state: "1800" },
        "sensor.kitchen_radar_target_2_x": { state: "0" },
        "sensor.kitchen_radar_target_2_y": { state: "0" },
      },
      areas: [
        { area_id: "kitchen", name: "Kitchen" },
        { area_id: "living_room", name: "Living Room" },
      ],
      entities: [{ entity_id: "sensor.juan_phone_area", platform: "bermuda" }],
    });
    client = new HomeAssistantClient({ url: ha.url, token: "token" });
    client.start();
    store = await BridgeStore.open(dir);
    server = await startBridgeServer({ port: 0, host: "127.0.0.1", bridgeName: "Test bridge", store, source: client, publicHost: "127.0.0.1", heartbeatMs: 300 });
    await waitFor(() => client.status === "connected");
  });

  afterEach(async () => {
    for (const c of connections.splice(0)) c.disconnect();
    await server.close();
    client.stop();
    await ha.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function pairPhone(): Promise<string> {
    const page = await http(server.port, "/");
    const pair = await http(server.port, "/", { form: { csrf: csrfFrom(page.body), action: "pair" } });
    expect(pair.status).toBe(303);
    const qrPage = await http(server.port, `/${String(pair.headers.location).replace(/^\.\//, "")}`);
    expect(qrPage.body).toContain("<svg");
    const link = unescapeHtml(/<code id="link">([^<]+)<\/code>/.exec(qrPage.body)![1]!);
    return link;
  }

  function connect(link: string) {
    const credentials = parsePairingLink(link);
    expect(credentials).not.toBeNull();
    const events: ConnectionEvent[] = [];
    const connection = new LocalBridgeConnection({
      credentials: credentials!,
      floors: plan(),
      random,
      socketFactory: (url) => new WebSocket(url),
    });
    connections.push(connection);
    connection.subscribe((e) => events.push(e));
    const latestSnapshot = (): Snapshot | undefined => {
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i]!;
        if (e.type === "snapshot") return e.snapshot;
      }
      return undefined;
    };
    return { connection, events, latestSnapshot };
  }

  it("serves a health check without names or data", async () => {
    const health = JSON.parse((await http(server.port, "/health", { host: "192.168.1.20" })).body) as Record<string, unknown>;
    expect(health).toEqual({ ok: true, version: "0.2.0", protocol: 2, homeAssistant: "connected" });
  });

  it("protects the setup page", async () => {
    expect((await http(server.port, "/", { host: "evil.example" })).status).toBe(403);
    const page = await http(server.port, "/");
    expect(page.status).toBe(200);
    expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(page.body).toContain("sensor.juan_phone_area");
    const noToken = await http(server.port, "/", { form: { action: "pair" } });
    expect(noToken.status).toBe(403);
    expect(store.devices()).toHaveLength(0);
  });

  it("pairs a phone and streams where people are", async () => {
    const page = await http(server.port, "/");
    const added = await http(server.port, "/", {
      form: { csrf: csrfFrom(page.body), action: "add-person", entity: "sensor.juan_phone_area", name: "Juan" },
    });
    expect(added.status).toBe(303);
    expect(store.people.map((p) => p.name)).toEqual(["Juan"]);

    const link = await pairPhone();
    const phone = connect(link);
    await phone.connection.connect();
    await waitFor(() => phone.latestSnapshot()?.tracks.length === 1);
    expect(phone.latestSnapshot()!.tracks[0]).toMatchObject({ personId: "juan", roomId: "kitchen", source: "phone" });
    expect(phone.connection.bridge.home?.areas.map((a) => a.name)).toEqual(["Kitchen", "Living Room"]);
    expect(phone.connection.bridge.live?.radars[0]).toMatchObject({ id: "sensor.kitchen_radar", targets: [{ index: 1, x: 350, y: 1800 }] });

    ha.setState("sensor.juan_phone_area", "Living Room");
    await waitFor(() => phone.latestSnapshot()?.tracks[0]?.roomId === "living-room");

    ha.setState("sensor.juan_phone_area", "unknown");
    await waitFor(() => phone.latestSnapshot()?.tracks.length === 0);

    // The QR page now says it's done.
    const device = store.devices()[0]!;
    expect((await http(server.port, `/?pair=${device.id}`)).body).toContain("Paired");
  });

  it("cuts a removed phone off straight away", async () => {
    const link = await pairPhone();
    const phone = connect(link);
    await phone.connection.connect();
    await waitFor(() => phone.connection.status === "live");
    const page = await http(server.port, "/");
    const id = store.devices()[0]!.id;
    await http(server.port, "/", { form: { csrf: csrfFrom(page.body), action: "remove-device", id } });
    await waitFor(() => phone.connection.bridge.errorCode === "unpaired", 8_000);
    expect(phone.connection.status).toBe("error");
  });

  it("tells an unknown phone nothing but the challenge", async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    const messages: string[] = [];
    socket.on("message", (d) => messages.push(d.toString()));
    await waitFor(() => messages.length === 1);
    expect(JSON.parse(messages[0]!)).toMatchObject({ type: "challenge", protocol: 2 });
    socket.send(JSON.stringify({ type: "auth", protocol: 2, deviceId: "AAAAAAAAAAAAAAAA", nonce: "x", proof: "y" }));
    await waitFor(() => socket.readyState === WebSocket.CLOSED);
    expect(JSON.parse(messages[1]!)).toMatchObject({ type: "auth_failed", reason: "unknown_device" });
    expect(messages).toHaveLength(2);
  });

  it("rejects a stale or wrong key", async () => {
    const link = await pairPhone();
    const credentials = parsePairingLink(link)!;
    const wrong = { ...credentials, key: parsePairingLink(await pairPhone())!.key };
    const connection = new LocalBridgeConnection({
      credentials: wrong,
      floors: plan(),
      random,
      socketFactory: (url) => new WebSocket(url),
    });
    connections.push(connection);
    await connection.connect();
    await waitFor(() => connection.bridge.errorCode === "unpaired");
  });
});
