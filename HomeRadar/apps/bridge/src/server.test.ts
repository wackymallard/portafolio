import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  IMAGE_CHUNK_BYTES,
  LocalBridgeConnection,
  PlanSync,
  addRectRoom,
  createEmptyFloor,
  PairRequestError,
  encodePairingLink,
  formatPairingCode,
  imageHash,
  parsePairingLink,
  requestPairing,
  setFloorImage,
  toSharedFloors,
  type ConnectionEvent,
  type Floor,
  type ImageMime,
  type PlanSyncRecord,
  type Snapshot,
} from "@homeradar/core";
import { adminAllowed } from "./admin";
import { HomeAssistantClient } from "./ha/client";
import { HistoryStore } from "./history";
import { IMAGE_DIR, PLAN_FILE, PlanStore } from "./plans";
import { BRIDGE_VERSION, startBridgeServer, type BridgeServer } from "./server";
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
  let plans: PlanStore;
  let history: HistoryStore;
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
    plans = await PlanStore.open(dir);
    // Visits count after half a second here, instead of 30 s.
    history = await HistoryStore.open(dir, { keepDays: 30, visits: { minStayMs: 500, rejoinMs: 1_500 } });
    server = await startBridgeServer({ port: 0, host: "127.0.0.1", bridgeName: "Test bridge", store, plans, history, source: client, publicHost: "127.0.0.1", heartbeatMs: 300 });
    await waitFor(() => client.status === "connected");
  });

  afterEach(async () => {
    for (const c of connections.splice(0)) c.disconnect();
    await server.close();
    await history.close();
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

  /** A phone with PlanSync wired up the way the app does it, keeping pictures in memory. */
  function syncingPhone(link: string, floors: Floor[]) {
    const credentials = parsePairingLink(link)!;
    const images = new Map<string, { bytes: Uint8Array; mime: ImageMime }>();
    const state = { floors, record: null as PlanSyncRecord | null };
    const connection = new LocalBridgeConnection({ credentials, floors, random, socketFactory: (url) => new WebSocket(url) });
    connections.push(connection);
    const sync = new PlanSync({
      bridgeId: credentials.bridgeId,
      floors,
      host: {
        send: (message) => connection.send(message),
        readImage: async (hash) => images.get(hash) ?? null,
        imageUri: async (hash) => (images.has(hash) ? `mem://${hash}` : null),
        writeImage: async (hash, mime, bytes) => {
          images.set(hash, { bytes, mime });
          return `mem://${hash}`;
        },
        applyPlan: async (next) => {
          state.floors = next;
          connection.setFloors(next);
        },
        saveRecord: async (record) => {
          state.record = record;
        },
      },
    });
    connection.subscribe((e) => {
      if (e.type === "status") sync.setOnline(e.status === "live");
      if (e.type === "plan") sync.handle(e.message);
    });
    const edit = (next: Floor[]) => {
      state.floors = next;
      connection.setFloors(next);
      sync.localChanged(next);
    };
    return { connection, sync, images, state, edit };
  }

  it("shares the floor plan and its picture between phones", async () => {
    // A 150 KB "photo": three pieces on the wire.
    const picture = new Uint8Array(IMAGE_CHUNK_BYTES * 2 + 20_000);
    for (let i = 0; i < picture.length; i += 1) picture[i] = (i * 7) % 256;
    picture.set([0xff, 0xd8, 0xff, 0xe0]);
    const hash = imageHash(picture);
    const withPicture = plan().map((f) => setFloorImage(f, { uri: "file:///photo.jpg", widthPx: 2000, heightPx: 1600, hash, bytes: picture.length }, 5));

    const one = syncingPhone(await pairPhone(), withPicture);
    one.images.set(hash, { bytes: picture, mime: "image/jpeg" });
    await one.connection.connect();
    await waitFor(() => one.sync.status.kind === "synced");
    expect(plans.plan?.revision).toBe(1);
    expect(plans.plan?.updatedBy).toBe("Phone 1");
    expect(await readdir(join(dir, IMAGE_DIR))).toEqual([`${hash}.jpg`]);
    expect((await stat(join(dir, PLAN_FILE))).mode & 0o777).toBe(0o600);

    const two = syncingPhone(await pairPhone(), [createEmptyFloor("main", "Main", 0)]);
    await two.connection.connect();
    await waitFor(() => two.sync.status.kind === "synced");
    expect(two.images.get(hash)?.bytes).toEqual(picture);
    expect(two.state.floors[0]!.image).toMatchObject({ uri: `mem://${hash}`, hash });
    expect(two.state.floors[0]!.rooms.map((r) => r.name)).toEqual(["Kitchen", "Living room"]);
    expect(two.state.record).toMatchObject({ revision: 1, dirty: false });

    // An edit on phone 2 reaches phone 1 while both are connected.
    const floor = two.state.floors[0]!;
    two.edit([addRectRoom(floor, { x: 0, y: 4000, width: 4000, height: 4000 }, "Bedroom").floor]);
    await waitFor(() => one.state.floors[0]!.rooms.length === 3);
    expect(plans.plan).toMatchObject({ revision: 2, updatedBy: "Phone 2" });
    await waitFor(() => one.sync.status.kind === "synced" && two.sync.status.kind === "synced");

    // The setup page summarises it.
    const page = await http(server.port, "/");
    expect(page.body).toContain("3 rooms");
    expect(page.body).toContain("Saved by Phone 2");
  });

  it("refuses plan messages from a phone that isn't paired", async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    const messages: string[] = [];
    socket.on("message", (d) => messages.push(d.toString()));
    await waitFor(() => messages.length === 1);
    socket.send(JSON.stringify({ type: "plan_put", requestId: "p1", baseRevision: 0, floors: toSharedFloors(plan()) }));
    await waitFor(() => socket.readyState === WebSocket.CLOSED);
    expect(plans.plan).toBeNull();
  });

  it("serves a health check without names or data", async () => {
    const health = JSON.parse((await http(server.port, "/health", { host: "192.168.1.20" })).body) as Record<string, unknown>;
    expect(health).toEqual({ ok: true, version: BRIDGE_VERSION, protocol: 2, homeAssistant: "connected" });
  });

  it("protects the setup page", async () => {
    expect((await http(server.port, "/", { host: "evil.example" })).status).toBe(403);
    const page = await http(server.port, "/");
    expect(page.status).toBe(200);
    expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(page.body).toContain("sensor.juan_phone_area");
    expect(page.body).toContain("<h2>Room sensors</h2>");
    expect(page.body).not.toContain("Radars found");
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

  /** A phone asking to pair by approval, the way the app does after finding the bridge. */
  function askToPair(label = "Test phone") {
    let code: string | null = null;
    const request = requestPairing({
      host: "127.0.0.1",
      port: server.port,
      label,
      random,
      socketFactory: (url) => new WebSocket(url),
      onCode: (c) => {
        code = c;
      },
    });
    // Keep a rejection from counting as unhandled before the test awaits it.
    request.result.catch(() => {});
    return { request, code: () => code };
  }

  const requestIds = (html: string) => [...html.matchAll(/name="action" value="approve-pair"><input type="hidden" name="id" value="([^"]+)"/g)].map((m) => m[1]!);

  it("pairs a phone by approving its code on the setup page", async () => {
    const phone = askToPair("Juan's iPhone");
    await waitFor(() => phone.code() !== null);
    const code = phone.code()!;
    expect(code).toMatch(/^\d{6}$/);

    // The setup page shows the same code; the poll number changed so an open page reloads.
    const page = await http(server.port, "/");
    expect(page.body).toContain("Juan&#39;s iPhone</strong> wants to pair");
    expect(page.body).toContain(formatPairingCode(code));
    expect(page.headers["content-security-policy"]).toMatch(/script-src 'sha256-[A-Za-z0-9+/=]+'/);
    expect(Number((await http(server.port, "/?pending")).body)).toBeGreaterThan(0);
    const [id] = requestIds(page.body);
    expect(id).toBeTruthy();

    const approved = await http(server.port, "/", { form: { csrf: csrfFrom(page.body), action: "approve-pair", id: id! } });
    expect(approved.status).toBe(303);
    const credentials = await phone.request.result;
    expect(credentials).toMatchObject({ bridgeId: store.bridgeId, bridgeName: "Test bridge", port: server.port });
    expect(credentials.hosts[0]).toBe("127.0.0.1");
    expect(store.findDevice(credentials.deviceId)?.label).toBe("Juan's iPhone");

    // The key it got works like one from a QR code.
    const connected = connect(encodePairingLink(credentials));
    await connected.connection.connect();
    await waitFor(() => connected.connection.bridge.home !== null);
    expect(store.findDevice(credentials.deviceId)?.pairedAt).not.toBeNull();
    // The request left the list.
    expect(requestIds((await http(server.port, "/")).body)).toEqual([]);
  });

  it("tells the phone when its request is declined, and turns away a flood", async () => {
    const first = askToPair();
    await waitFor(() => first.code() !== null);
    const page = await http(server.port, "/");
    const [id] = requestIds(page.body);
    await http(server.port, "/", { form: { csrf: csrfFrom(page.body), action: "deny-pair", id: id! } });
    await expect(first.request.result).rejects.toMatchObject({ code: "denied" });
    expect(store.devices()).toEqual([]);

    const waiting = [askToPair("A"), askToPair("B"), askToPair("C")];
    await waitFor(() => waiting.every((w) => w.code() !== null));
    const extra = askToPair("D");
    await expect(extra.request.result).rejects.toMatchObject({ code: "busy" });

    // A phone that gives up leaves the list; approving it afterwards says so.
    const listed = requestIds((await http(server.port, "/")).body);
    expect(listed).toHaveLength(3);
    waiting[0]!.request.cancel();
    await waitFor(() => server.pairings.list().length === 2);
    const after = await http(server.port, "/");
    expect(requestIds(after.body)).toHaveLength(2);
    const gone = await http(server.port, "/", { form: { csrf: csrfFrom(after.body), action: "approve-pair", id: listed[listed.length - 1]! } });
    expect([303, 400]).toContain(gone.status);
    for (const w of waiting) w.request.cancel();
  });

  it("stops if the bridge's answer doesn't match its commitment", async () => {
    // A fake "bridge" that reveals a different nonce from the one it committed to.
    const { WebSocketServer } = await import("ws");
    const fake = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((r) => fake.once("listening", r));
    const port = (fake.address() as { port: number }).port;
    fake.on("connection", (ws) => {
      ws.on("message", (raw) => {
        const m = JSON.parse(String(raw)) as { type: string };
        if (m.type === "pair_hello") {
          const pub = Buffer.alloc(32, 9).toString("base64url");
          ws.send(JSON.stringify({ type: "pair_commit", pub, commit: Buffer.alloc(32, 1).toString("base64url") }));
        } else if (m.type === "pair_nonce") {
          ws.send(JSON.stringify({ type: "pair_reveal", nonce: Buffer.alloc(32, 2).toString("base64url") }));
        }
      });
    });
    let shown = false;
    const request = requestPairing({ host: "127.0.0.1", port, random, socketFactory: (url) => new WebSocket(url), onCode: () => (shown = true) });
    const error = await request.result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PairRequestError);
    expect((error as PairRequestError).code).toBe("tampered");
    expect(shown).toBe(false);
    await new Promise<void>((r) => fake.close(() => r()));
  });

  it("fuses phones and radars into dots on the shared plan", async () => {
    const page = await http(server.port, "/");
    await http(server.port, "/", {
      form: { csrf: csrfFrom(page.body), action: "add-person", entity: "sensor.juan_phone_area", name: "Juan" },
    });
    // No shared plan yet: live updates carry no dots, phones place people by room.
    await waitFor(() => server.model.live().people.length === 1);
    expect(server.model.live().tracks).toBeUndefined();

    // A plan with the kitchen radar on the top wall, facing in.
    const [floor] = plan();
    const radar = { id: "kitchen_radar", roomId: "kitchen", entityPrefix: "sensor.kitchen_radar", pose: { x: 2000, y: 40, rotationDeg: 90 }, flipX: false, rangeMm: 6000, fovDeg: 120 };
    expect((await plans.save(0, toSharedFloors([{ ...floor!, sensors: [radar] }])!, "Test")).ok).toBe(true);
    // Juan's phone says kitchen and the radar sees a body there. Home Assistant
    // holds a reading until it changes, so it takes a second, new reading (a
    // real radar jitters) before the body counts as seen twice.
    await waitFor(() => server.model.live().tracks !== undefined);
    expect(server.model.live().tracks).toEqual([expect.objectContaining({ personId: "juan", source: "phone" })]);
    ha.setState("sensor.kitchen_radar_target_1_x", "360");
    const juan = () => server.model.live().tracks?.find((t) => t.personId === "juan");
    await waitFor(() => juan()?.source === "phone+radar");
    // Target (360, 1800) from a radar at (2000, 40) facing down is at (1640, 1840) on the plan.
    expect(juan()).toMatchObject({ roomId: "kitchen", floorId: "main" });
    expect(Math.hypot(juan()!.position.x - 1640, juan()!.position.y - 1840)).toBeLessThan(100);

    // Something else walks about the kitchen: the dog, an unknown dot.
    ha.setState("sensor.kitchen_radar_target_2_x", "-1000");
    ha.setState("sensor.kitchen_radar_target_2_y", "2500");
    await new Promise((r) => setTimeout(r, 250));
    ha.setState("sensor.kitchen_radar_target_2_x", "-1050");
    await waitFor(() => server.model.live().tracks?.some((t) => t.personId === null) === true);
    expect(server.model.live().tracks?.find((t) => t.personId === null)).toMatchObject({ source: "radar", roomId: "kitchen" });
    expect(juan()?.source).toBe("phone+radar");

    // Plan forgotten: back to no dots.
    await plans.clear();
    await waitFor(() => server.model.live().tracks === undefined);
  });

  it("remembers which rooms people were in, and forgets on request", async () => {
    let page = await http(server.port, "/");
    await http(server.port, "/", { form: { csrf: csrfFrom(page.body), action: "add-person", entity: "sensor.juan_phone_area", name: "Juan" } });
    const phone = connect(await pairPhone());
    await phone.connection.connect();
    await waitFor(() => phone.connection.bridge.features !== null);
    expect(phone.connection.bridge.features).toEqual(["history"]);
    const start = Date.now() - 1_000;

    // No plan: the phone's area is the room.
    await new Promise((r) => setTimeout(r, 900));
    ha.setState("sensor.juan_phone_area", "Living Room");
    await new Promise((r) => setTimeout(r, 900));
    const answer = await phone.connection.history(start, Date.now() + 1_000);
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.keepDays).toBe(30);
    expect(answer.visits.map((v) => [v.personId, v.name, v.areaId, v.end === null])).toEqual([
      ["juan", "Kitchen", "kitchen", false],
      ["juan", "Living Room", "living_room", true],
    ]);

    // The setup page says what's kept.
    page = await http(server.port, "/");
    expect(page.body).toContain("Activity history");
    expect(page.body).toContain("2 room visits stored");

    // Clearing from a phone: every phone hears about it.
    const other = connect(await pairPhone());
    await other.connection.connect();
    await waitFor(() => other.connection.bridge.features !== null);
    expect(phone.connection.clearHistory()).toBe(true);
    await waitFor(() => other.events.some((e) => e.type === "history_cleared"));
    expect(history.count).toBe(0);

    // Removing someone deletes their visits.
    ha.setState("sensor.juan_phone_area", "Kitchen");
    await waitFor(() => history.count > 0);
    page = await http(server.port, "/");
    await http(server.port, "/", { form: { csrf: csrfFrom(page.body), action: "remove-person", id: "juan" } });
    expect(history.count).toBe(0);

    // The setup page's delete button needs the box ticked.
    page = await http(server.port, "/");
    const refused = await http(server.port, "/", { form: { csrf: csrfFrom(page.body), action: "clear-history" } });
    expect(refused.status).toBe(400);
    const cleared = await http(server.port, "/", { form: { csrf: csrfFrom(page.body), action: "clear-history", confirm: "yes" } });
    expect(cleared.status).toBe(303);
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

describe("setup page without phone sensors", () => {
  it("tells iPhone owners to set up Private BLE Device first", async () => {
    const dir = await mkdtemp(join(tmpdir(), "homeradar-bridge-"));
    const ha = await startFakeHomeAssistant({ token: "token", states: {} });
    const client = new HomeAssistantClient({ url: ha.url, token: "token" });
    client.start();
    const store = await BridgeStore.open(dir);
    const plans = await PlanStore.open(dir);
    const history = await HistoryStore.open(dir, { keepDays: 30 });
    const server = await startBridgeServer({ port: 0, host: "127.0.0.1", bridgeName: "Test bridge", store, plans, history, source: client, publicHost: "127.0.0.1" });
    try {
      await waitFor(() => client.status === "connected");
      const page = await http(server.port, "/");
      expect(page.body).toContain("No Bermuda area sensors found.");
      expect(page.body).toContain("Using an iPhone? Set up Private BLE Device first, then track it in Bermuda (guide steps 9–10).");
    } finally {
      await server.close();
      await history.close();
      client.stop();
      await ha.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
