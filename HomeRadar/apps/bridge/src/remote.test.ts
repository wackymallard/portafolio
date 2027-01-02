import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startNodeRelay, type NodeRelay } from "@homeradar/relay/node";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  LocalBridgeConnection,
  addRectRoom,
  createEmptyFloor,
  parsePairingLink,
  requestPairing,
  toSharedFloors,
  type BridgeCredentials,
  type ConnectionEvent,
  type Floor,
  type Snapshot,
} from "@homeradar/core";
import { HomeAssistantClient } from "./ha/client";
import { HistoryStore } from "./history";
import { PlanStore } from "./plans";
import { startBridgeServer, type BridgeServer } from "./server";
import { BridgeStore } from "./store";
import { startFakeHomeAssistant, type FakeHomeAssistant } from "./testing/fakeHomeAssistant";

const waitFor = async (check: () => boolean, ms = 8_000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("Timed out waiting");
    await new Promise((r) => setTimeout(r, 15));
  }
};

function http(port: number, path: string, options: { host?: string; form?: Record<string, string> } = {}) {
  const body = options.form ? new URLSearchParams(options.form).toString() : undefined;
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: body ? "POST" : "GET",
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

describe("remote access and wall screens (milestone 6)", () => {
  let dir: string;
  let ha: FakeHomeAssistant;
  let client: HomeAssistantClient;
  let server: BridgeServer;
  let store: BridgeStore;
  let history: HistoryStore;
  let relay: NodeRelay;
  const connections: LocalBridgeConnection[] = [];

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-remote-"));
    relay = await startNodeRelay();
    ha = await startFakeHomeAssistant({
      token: "token",
      states: { "sensor.juan_phone_area": { state: "Kitchen", attributes: { friendly_name: "Juan Phone Area" } } },
      areas: [
        { area_id: "kitchen", name: "Kitchen" },
        { area_id: "living_room", name: "Living Room" },
      ],
      entities: [{ entity_id: "sensor.juan_phone_area", platform: "bermuda" }],
    });
    client = new HomeAssistantClient({ url: ha.url, token: "token" });
    client.start();
    store = await BridgeStore.open(dir);
    await store.addPerson("Juan", "sensor.juan_phone_area");
    const plans = await PlanStore.open(dir);
    await plans.save(0, toSharedFloors(plan())!, "Phone 1");
    history = await HistoryStore.open(dir, { keepDays: 30, visits: { minStayMs: 300, rejoinMs: 1_000 } });
    const webDir = join(dir, "web");
    await mkdir(join(webDir, "_expo", "static", "js"), { recursive: true });
    await writeFile(join(webDir, "index.html"), "<!doctype html><title>HomeRadar</title>");
    await writeFile(join(webDir, "_expo", "static", "js", "entry-abc.js"), "console.log(1)");
    server = await startBridgeServer({
      port: 0,
      host: "127.0.0.1",
      bridgeName: "Test bridge",
      store,
      plans,
      history,
      source: client,
      publicHost: "127.0.0.1",
      heartbeatMs: 300,
      webDir,
      relayClient: { pingMs: 200, deadAfterMs: 1_500, maxRetryMs: 500 },
    });
    await waitFor(() => client.status === "connected");
  });

  afterEach(async () => {
    for (const c of connections.splice(0)) c.disconnect();
    await server.close();
    await history.close();
    client.stop();
    await ha.close();
    await relay.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function setup(action: string, extra: Record<string, string> = {}) {
    const page = await http(server.port, "/");
    return http(server.port, "/", { form: { csrf: csrfFrom(page.body), action, ...extra } });
  }

  async function turnOnRemote() {
    const on = await setup("remote-on", { url: relay.url });
    expect(on.status).toBe(303);
    await waitFor(() => server.remote.status.state === "connected");
  }

  async function pairingPage(action: "pair" | "pair-screen") {
    const pair = await setup(action);
    expect(pair.status).toBe(303);
    return (await http(server.port, `/${String(pair.headers.location).replace(/^\.\//, "")}`)).body;
  }

  /** A phone; `away` blocks every home address, as on mobile data. */
  function phone(credentials: BridgeCredentials, opts: { away?: boolean } = {}) {
    const events: ConnectionEvent[] = [];
    const connection = new LocalBridgeConnection({
      credentials,
      floors: plan(),
      random,
      socketFactory: (url) => new WebSocket(opts.away && url.endsWith(`:${server.port}/ws`) ? "ws://127.0.0.1:1/ws" : url),
    });
    connections.push(connection);
    connection.subscribe((e) => events.push(e));
    const snapshot = (): Snapshot | undefined => {
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i]!;
        if (e.type === "snapshot") return e.snapshot;
      }
      return undefined;
    };
    return { connection, events, snapshot };
  }

  it("is off until turned on, and refuses an address that isn't a relay", async () => {
    expect(server.remote.status.state).toBe("off");
    expect((await http(server.port, "/")).body).toContain("Remote access</h2><p>Off.");
    const bad = await setup("remote-on", { url: "http://relay.example.com" });
    expect(bad.status).toBe(400);
    expect(unescapeHtml(bad.body)).toContain("That isn't a relay address");
    expect(store.remote).toBeNull();
  });

  it("shows the map away from home through the relay, which only passes envelopes along", async () => {
    await turnOnRemote();
    const qrPage = await pairingPage("pair");
    const link = unescapeHtml(/<code id="link">([^<]+)<\/code>/.exec(qrPage)![1]!);
    const credentials = parsePairingLink(link)!;
    expect(credentials.relay).toEqual({ url: relay.url, relayId: store.remote!.relayId });
    // The bridge's token for the relay never goes to phones.
    expect(link).not.toContain(store.remote!.token);

    const away = phone(credentials, { away: true });
    await away.connection.connect();
    await waitFor(() => away.connection.status === "live" && (away.snapshot()?.tracks.length ?? 0) === 1);
    expect(away.connection.bridge.route).toBe("relay");
    expect(away.snapshot()!.tracks[0]).toMatchObject({ personId: "juan", roomId: "kitchen" });
    expect(relay.phoneCount(store.remote!.relayId)).toBe(1);
    expect((await http(server.port, "/")).body).toContain("1 connected through it");

    // History works the same way.
    await waitFor(() => history.count > 0);
    const answer = await away.connection.history(Date.now() - 3_600_000, Date.now() + 1);
    expect(answer.ok).toBe(true);

    ha.setState("sensor.juan_phone_area", "Living Room");
    await waitFor(() => away.snapshot()?.tracks[0]?.roomId === "living-room");
  });

  it("refuses pairing requests that come through the relay", async () => {
    await turnOnRemote();
    // Anyone who learned the relay address could knock; only the home network may ask to pair.
    const request = requestPairing({
      host: "127.0.0.1",
      port: server.port,
      random,
      socketFactory: () => new WebSocket(`${relay.url.replace(/^http/, "ws")}/phone/${store.remote!.relayId}`),
      onCode: () => {
        throw new Error("No code should be shown");
      },
    });
    await expect(request.result).rejects.toMatchObject({ code: "not_here" });
    expect(server.pairings.list()).toEqual([]);
  });

  it("tells phones at home about the relay when it's turned on, and when it's turned off", async () => {
    const link = unescapeHtml(/<code id="link">([^<]+)<\/code>/.exec(await pairingPage("pair"))![1]!);
    const credentials = parsePairingLink(link)!;
    expect(credentials.relay).toBeUndefined();
    const home = phone(credentials);
    await home.connection.connect();
    await waitFor(() => home.connection.status === "live");
    await turnOnRemote();
    await waitFor(() => home.events.some((e) => e.type === "relay" && e.relay?.relayId === store.remote!.relayId));
    expect(home.connection.currentCredentials.relay?.url).toBe(relay.url);

    // A second phone away from home, with the saved relay.
    const away = phone(home.connection.currentCredentials, { away: true });
    await away.connection.connect();
    await waitFor(() => away.connection.status === "live");

    const off = await setup("remote-off");
    expect(off.status).toBe(303);
    await waitFor(() => home.events.some((e) => e.type === "relay" && e.relay === null));
    // The phone that was away is cut off.
    await waitFor(() => away.connection.status !== "live");
    expect(relay.bridgeConnected(store.remote!.relayId)).toBe(false);
    expect(store.remote?.enabled).toBe(false);
  });

  it("gets phones back after the bridge loses its connection to the relay", async () => {
    await turnOnRemote();
    const link = unescapeHtml(/<code id="link">([^<]+)<\/code>/.exec(await pairingPage("pair"))![1]!);
    const away = phone(parsePairingLink(link)!, { away: true });
    await away.connection.connect();
    await waitFor(() => away.connection.status === "live");
    relay.dropBridge(store.remote!.relayId);
    await waitFor(() => away.connection.status !== "live");
    await waitFor(() => server.remote.status.state === "connected");
    await waitFor(() => away.connection.status === "live", 15_000);
    expect(away.connection.bridge.route).toBe("relay");
  }, 20_000);

  it("pairs a wall screen that can look but not change anything", async () => {
    await turnOnRemote();
    const page = unescapeHtml(await pairingPage("pair-screen"));
    const home = /http:\/\/127\.0\.0\.1:\d+\/app\/dashboard#pair=([^<\s"]+)/.exec(page);
    const anywhere = new RegExp(`${relay.url.replace(/[.:/]/g, "\\$&")}/app/dashboard#pair=([^<\\s"]+)`).exec(page);
    expect(home).not.toBeNull();
    expect(anywhere).not.toBeNull();
    const credentials = parsePairingLink(decodeURIComponent(home![1]!))!;
    expect(credentials.screen).toBe(true);
    expect(credentials.relay?.relayId).toBe(store.remote!.relayId);

    const screen = phone(credentials, { away: true });
    await screen.connection.connect();
    await waitFor(() => screen.connection.status === "live" && screen.connection.bridge.features !== null);
    expect(store.devices().find((d) => d.role === "screen")?.label).toBe("Screen 1");
    expect((await http(server.port, "/")).body).toContain("Screen 1");

    const results: ConnectionEvent[] = [];
    screen.connection.subscribe((e) => results.push(e));
    screen.connection.send({ type: "plan_put", requestId: "r1", baseRevision: 1, floors: [] });
    await waitFor(() => results.some((e) => e.type === "plan"));
    const result = results.find((e) => e.type === "plan");
    expect(result?.type === "plan" && result.message).toMatchObject({ type: "plan_result", ok: false, code: "invalid" });
    await waitFor(() => history.count > 0);
    const before = history.count;
    expect(screen.connection.clearHistory()).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    expect(history.count).toBeGreaterThanOrEqual(before);
    expect(results.some((e) => e.type === "history_cleared")).toBe(false);
  });

  it("serves the dashboard to the home network, and nothing else", async () => {
    // A tablet on the Wi-Fi (not this computer): the dashboard opens, the setup page doesn't.
    const lan = { host: "192.168.1.20:8099" };
    const page = await http(server.port, "/app/dashboard", lan);
    expect(page.status).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.headers["x-frame-options"]).toBe("DENY");
    const script = await http(server.port, "/app/_expo/static/js/entry-abc.js", lan);
    expect(script.body).toBe("console.log(1)");
    expect(script.headers["cache-control"]).toContain("immutable");
    expect((await http(server.port, "/app", lan)).status).toBe(302);
    expect((await http(server.port, "/app/missing.png", lan)).status).toBe(404);
    expect((await http(server.port, "/app/%2e%2e/bridge.json", lan)).status).toBe(404);
    expect((await http(server.port, "/app/..%2f..%2fbridge.json", lan)).status).toBe(404);
    expect((await http(server.port, "/", lan)).status).toBe(403);
  });
});
