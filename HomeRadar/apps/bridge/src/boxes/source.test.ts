import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addRectRoom, createEmptyFloor, toSharedFloors } from "@homeradar/core";
import { ConnectionRefusedError, EncryptionKeyInvalidError, EspHomeClient, type EspHomeClientOptions } from "esphome-client";
import { MockTransport, mockDeviceInfo, pushBluetoothAdvertisementsBatch, pushHandshake } from "esphome-client/testing";
import { HistoryStore } from "../history";
import { HomeModel } from "../home";
import { PlanStore } from "../plans";
import { startBridgeServer } from "../server";
import { BridgeStore, STORE_FILE } from "../store";
import { addressFor } from "../testing/phoneAddress";
import { foundBox } from "./finder";
import { DirectSource, entitySlug, isBoxKey, parseBoxAddress, stateText } from "./source";

const KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
const OTHER_KEY = "AQECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";

const waitFor = async (check: () => boolean, ms = 4_000) => {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

type Handler = (payload: never) => void;

/** A room box as the ESPHome client shows it. The real protocol is checked against esphome/tests/pretend-box.yaml. */
class FakeBox {
  up = true;
  key = KEY;
  name = "kitchen-radar";
  friendlyName = "Kitchen Radar";
  entities = [
    { key: 1, type: "text_sensor", name: "Target 1 XY" },
    { key: 2, type: "text_sensor", name: "Target 2 XY" },
    { key: 3, type: "text_sensor", name: "Target 3 XY" },
    { key: 4, type: "sensor", name: "Bluetooth Heard" },
    { key: 5, type: "switch", name: "Radar Bluetooth" },
  ];
  commands: unknown[] = [];
  hosts: string[] = [];
  private live = new Set<Map<string, Handler[]>>();

  client = (options: EspHomeClientOptions): EspHomeClient => {
    const handlers = new Map<string, Handler[]>();
    const emit = (event: string, payload: unknown) => handlers.get(event)?.forEach((h) => h(payload as never));
    const drop = () => this.live.delete(handlers);
    return {
      on: (event: string, handler: Handler) => void handlers.set(event, [...(handlers.get(event) ?? []), handler]),
      connect: async () => {
        this.hosts.push(options.host);
        if (!this.up) throw new ConnectionRefusedError("refused", "ECONNREFUSED");
        if (options.psk !== this.key) throw new EncryptionKeyInvalidError("bad key");
        this.live.add(handlers);
        emit("entities", this.entities);
      },
      deviceInfo: () => ({ name: this.name, friendlyName: this.friendlyName, macAddress: "06:35:69:AB:F6:79" }),
      getEntitiesWithIds: () => this.entities.map((e) => ({ ...e, id: `${e.type}-${entitySlug(e.name)}` })),
      command: (id: string, command: unknown) => void this.commands.push([id, command]),
      disconnect: drop,
      disconnectAsync: async () => void drop(),
    } as unknown as EspHomeClient;
  };

  say(key: number, state?: unknown): void {
    const type = this.entities.find((e) => e.key === key)!.type;
    for (const handlers of this.live) handlers.get("telemetry")?.forEach((h) => h({ key, type, entity: "", state } as never));
  }

  powerCut(): void {
    this.up = false;
    for (const handlers of [...this.live]) handlers.get("lifecycle")?.forEach((h) => h({ kind: "disconnect" } as never));
  }
}

describe("reading a box", () => {
  it("names entities as Home Assistant does", () => {
    expect(entitySlug("Kitchen Radar")).toBe("kitchen_radar");
    expect(entitySlug("Salle à manger")).toBe("salle_a_manger");
  });

  it("knows that false, 0 and empty are left out on the wire", () => {
    expect(stateText({ type: "sensor" })).toBe("0");
    expect(stateText({ type: "sensor", state: -58 })).toBe("-58");
    expect(stateText({ type: "sensor", state: NaN })).toBe("unknown");
    expect(stateText({ type: "binary_sensor" })).toBe("off");
    expect(stateText({ type: "switch", state: true })).toBe("on");
    expect(stateText({ type: "text_sensor", state: "-120,2000" })).toBe("-120,2000");
    expect(stateText({ type: "text_sensor", missingState: true })).toBe("unknown");
    expect(stateText({ type: "light", state: true })).toBeNull();
  });

  it("checks keys and addresses", () => {
    expect(isBoxKey(KEY)).toBe(true);
    expect(isBoxKey("short=")).toBe(false);
    expect(parseBoxAddress(" kitchen-radar.local ")).toEqual({ host: "kitchen-radar.local", port: 6053 });
    expect(parseBoxAddress("192.168.1.50:6054")).toEqual({ host: "192.168.1.50", port: 6054 });
    for (const bad of ["", "http://x", "a b", "x:0", "x:99999"]) expect(parseBoxAddress(bad)).toBeNull();
  });

  it("reads announcements, and skips ones it can't use", () => {
    const service = { name: "kitchen-radar", host: "kitchen-radar.local", port: 6053, addresses: ["fe80::1", "192.168.1.50"], txt: { friendly_name: "Kitchen Radar" } };
    expect(foundBox(service)).toEqual({ deviceName: "kitchen-radar", name: "Kitchen Radar", address: "192.168.1.50", port: 6053, mac: "", kit: false });
    expect(foundBox({ ...service, txt: { mac: "063569abf679", project_name: "homeradar.kit_box" } })).toMatchObject({ mac: "063569ABF679", kit: true });
    expect(foundBox({ ...service, addresses: ["fe80::1"] })).toBeNull();
    expect(foundBox({ ...service, name: "<script>" })).toBeNull();
  });
});

describe("DirectSource", () => {
  let dir: string;
  let store: BridgeStore;
  let box: FakeBox;
  let source: DirectSource;
  const add = (over: Partial<{ address: string; key: string; room: string }> = {}) =>
    source.addBox({ address: "192.168.1.50", key: KEY, room: "Kitchen", ...over });
  const target = () => source.states.get("sensor.kitchen_radar_target_1_xy")?.state;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-boxes-"));
    store = await BridgeStore.open(dir);
    box = new FakeBox();
    source = new DirectSource(store, { createClient: box.client, retryMs: 10, retryMaxMs: 20 });
  });
  afterEach(async () => {
    await source.stop();
    await rm(dir, { recursive: true, force: true });
  });

  it("adds a box that the model sees as a working radar in its room", async () => {
    const model = new HomeModel(store, source, { throttleMs: 5 });
    await add();
    expect(model.discovery).toMatchObject({
      radars: [{ id: "sensor.kitchen_radar", name: "Kitchen Radar", areaId: "kitchen" }],
      areas: [{ id: "kitchen", name: "Kitchen" }],
    });
    await waitFor(() => box.hosts.length === 2);
    box.say(1, "350,1800");
    box.say(2, "NA");
    box.say(4);
    await waitFor(() => model.live().radars[0]?.targets.length === 1);
    expect(model.live()).toMatchObject({ ha: "connected", radars: [{ available: true, targets: [{ index: 1, x: 350, y: 1800 }] }] });
    expect(model.radarHealth()[0]).toMatchObject({ state: "working", bluetoothHeard: 0 });
    model.stop();
  });

  it("doesn't count a repeated value as an update", async () => {
    await add();
    await waitFor(() => box.hosts.length === 2);
    let updates = 0;
    source.on("states", () => updates++);
    box.say(1, "NA");
    box.say(1, "NA");
    expect(updates).toBe(1);
  });

  it("explains what's wrong instead of saving a box that doesn't work", async () => {
    await expect(add({ address: "http://x" })).rejects.toThrow(/address/);
    await expect(add({ key: "nope" })).rejects.toThrow(/44 characters/);
    await expect(add({ room: " " })).rejects.toThrow(/room/);
    await expect(add({ key: OTHER_KEY })).rejects.toThrow(/refused that key/);
    box.up = false;
    await expect(add()).rejects.toThrow(/Couldn't reach/);
    box.up = true;
    box.entities = box.entities.slice(3);
    await expect(add()).rejects.toThrow(/no Target 1 XY/);
    expect(store.boxes).toEqual([]);
  });

  it("refuses the same box twice, and two boxes with one name", async () => {
    await add();
    await expect(add()).rejects.toThrow(/already added/);
    const twin = new FakeBox();
    twin.name = "other";
    const other = new DirectSource(store, { createClient: (o) => Object.assign(twin.client(o), { deviceInfo: () => ({ name: "other", friendlyName: "Kitchen Radar", macAddress: "AA" }) }) });
    await expect(other.addBox({ address: "192.168.1.51", key: KEY, room: "Hall" })).rejects.toThrow(/already called/);
    await other.stop();
  });

  it("shows a box as offline when it drops, and picks it up again", async () => {
    await add();
    await waitFor(() => box.hosts.length === 2);
    box.say(1, "350,1800");
    expect(target()).toBe("350,1800");
    box.powerCut();
    expect(target()).toBe("unavailable");
    expect(source.problem("kitchen_radar")).toBe("unreachable");
    box.up = true;
    await waitFor(() => source.problem("kitchen_radar") === null);
    box.say(1, "360,1800");
    expect(target()).toBe("360,1800");
    // Someone gave the box a new key.
    box.key = OTHER_KEY;
    box.powerCut();
    box.up = true;
    await waitFor(() => source.problem("kitchen_radar") === "wrong_key");
  });

  it("remembers boxes, listing them as offline until they answer, and follows a new address", async () => {
    await add();
    await source.stop();
    box.hosts = [];
    const finder = { boxes: () => [{ deviceName: "kitchen-radar", name: "Kitchen Radar", address: "192.168.1.99", port: 6053, mac: "", kit: false }], stop: () => {} };
    source = new DirectSource(await BridgeStore.open(dir), { createClient: box.client, finder });
    expect(target()).toBe("unavailable");
    expect(source.found()).toEqual([]);
    source.start();
    await waitFor(() => box.hosts.length === 1);
    expect(box.hosts).toEqual(["192.168.1.99"]);
  });

  it("forgets a removed box and its key", async () => {
    await add();
    expect((await stat(join(dir, STORE_FILE))).mode & 0o777).toBe(0o600);
    await source.removeBox("kitchen_radar");
    expect(source.states.size).toBe(0);
    expect(await readFile(join(dir, STORE_FILE), "utf8")).not.toContain(KEY);
  });

  it("turns the radar's own Bluetooth off", async () => {
    await add();
    await waitFor(() => box.hosts.length === 2 && source.turnOffRadarBluetooth("kitchen_radar"));
    expect(box.commands).toEqual([["switch-radar_bluetooth", { state: false }]]);
    expect(source.turnOffRadarBluetooth("nope")).toBe(false);
  });

  it("works from the setup page to an unnamed dot on the plan, without Home Assistant", async () => {
    const plans = await PlanStore.open(dir);
    const server = await startBridgeServer({ port: 0, host: "127.0.0.1", bridgeName: "Kit", store, plans, source, publicHost: "127.0.0.1" });
    const url = `http://localhost:${server.port}/`;
    const page = await (await fetch(url)).text();
    expect(page).toContain("No room boxes yet");
    expect(page).not.toContain("Phone sensors found");
    const csrf = /name="csrf" value="([^"]+)"/.exec(page)![1]!;
    const post = (form: Record<string, string>) => fetch(url, { method: "POST", body: new URLSearchParams({ csrf, ...form }) });

    const refused = await post({ action: "add-box", address: "192.168.1.50", key: OTHER_KEY, room: "Kitchen" });
    expect(refused.status).toBe(400);
    expect(await refused.text()).toContain("refused that key");
    const added = await (await post({ action: "add-box", address: "192.168.1.50", key: KEY, room: "Kitchen" })).text();
    expect(added).toContain("Kitchen Radar");
    expect(added).not.toContain(KEY);

    const { floor } = addRectRoom({ ...createEmptyFloor("main", "Main", 0), widthMm: 10_000, heightMm: 8_000 }, { x: 0, y: 0, width: 4_000, height: 4_000 }, "Kitchen");
    const radar = { id: "kitchen_radar", roomId: "kitchen", entityPrefix: "sensor.kitchen_radar", pose: { x: 2_000, y: 40, rotationDeg: 90 }, flipX: false, rangeMm: 6_000, fovDeg: 120 };
    await plans.save(0, toSharedFloors([{ ...floor, sensors: [radar] }])!, "Test");
    await waitFor(() => source.problem("kitchen_radar") === null && box.hosts.length >= 3);
    let x = 300;
    const walking = setInterval(() => box.say(1, `${(x += 20)},1800`), 50);
    await waitFor(() => server.model.live().tracks?.length === 1);
    clearInterval(walking);
    expect(server.model.live().tracks![0]).toMatchObject({ personId: null, source: "radar", roomId: "kitchen" });
    await server.close();
  });
});

describe("finding phones without Home Assistant", () => {
  const PHONE_KEY = "ec0234a357c8ad05341010a60a397d9b";
  const fast = { windowMs: 400, marginDb: 5, holdMs: 30, silentHoldMs: 60, awayMs: 1_500 };
  const stored = (id: string, name: string, room: string) => ({ id, name, deviceName: id, mac: id, host: `${id}.local`, port: 6053, key: KEY, room });
  let dir: string;
  let store: BridgeStore;
  let source: DirectSource;
  let wires: Map<string, MockTransport>;

  /** The real ESPHome client, reading the bytes a box would send (without encryption, which this stand-in can't do). */
  const createClient = (o: EspHomeClientOptions) => {
    const wire = new MockTransport();
    wires.set(o.host, wire);
    pushHandshake(wire, { deviceInfo: mockDeviceInfo({ name: o.host, bluetoothProxyFeatureFlags: 33 }) });
    return new EspHomeClient({ ...o, psk: null, keepAlive: false, transportFactory: () => wire });
  };
  const hear = (host: string, rssi: number, address: bigint) =>
    pushBluetoothAdvertisementsBatch(wires.get(host)!, [
      { address, addressType: 1, data: Buffer.from([2, 1, 6]), rssi },
      // The neighbour's phone, right by the box.
      { address: 0x5a1122334455n, addressType: 1, data: Buffer.alloc(0), rssi: -30 },
    ]);
  const where = () => source.states.get("sensor.juan_phone_area")?.state;
  const connected = () => wires.size === 2 && ["kitchen.local", "hall.local"].every((h) => wires.get(h)!.outboundFrames.length > 2);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-phones-"));
    store = await BridgeStore.open(dir);
    await store.addBox(stored("kitchen", "Kitchen Radar", "Kitchen"));
    await store.addBox(stored("hall", "Hall Radar", "Hall"));
    wires = new Map();
    source = new DirectSource(store, { createClient, phoneRooms: fast, phoneTickMs: 10 });
  });
  afterEach(async () => {
    await source.stop();
    await rm(dir, { recursive: true, force: true });
  });

  it("follows a phone between rooms as its address changes, then calls it not home", async () => {
    source.start();
    await waitFor(connected);
    const before = wires.get("kitchen.local")!.outboundFrames.length;
    await source.addPhone("Juan", PHONE_KEY);
    // Only now does it ask the box for Bluetooth: see BoxLink.listen.
    await waitFor(() => wires.get("kitchen.local")!.outboundFrames.length > before);
    const model = new HomeModel(store, source, { throttleMs: 5 });
    expect(where()).toBe("unknown");

    const first = setInterval(() => (hear("kitchen.local", -50, addressFor(PHONE_KEY, 1)), hear("hall.local", -75, addressFor(PHONE_KEY, 1))), 20);
    await waitFor(() => where() === "Kitchen");
    clearInterval(first);
    await waitFor(() => model.live().people[0]?.areaId === "kitchen");
    expect(source.heardBy("juan")).toEqual([{ boxId: "kitchen", name: "Kitchen Radar", rssi: -50 }, { boxId: "hall", name: "Hall Radar", rssi: -75 }]);

    const second = setInterval(() => (hear("kitchen.local", -80, addressFor(PHONE_KEY, 99)), hear("hall.local", -50, addressFor(PHONE_KEY, 99))), 20);
    await waitFor(() => where() === "Hall");
    clearInterval(second);
    await waitFor(() => where() === "not_home");
    model.stop();
  });

  it("leaves a box's Bluetooth alone until there's a phone to find", async () => {
    source.start();
    await waitFor(connected);
    await new Promise((r) => setTimeout(r, 50));
    const types = () => wires.get("kitchen.local")!.outboundFrames.map((f) => f.type);
    const SUBSCRIBE = 66;
    const UNSUBSCRIBE = 87;
    expect(types()).not.toContain(SUBSCRIBE);
    await source.addPhone("Juan", PHONE_KEY);
    await waitFor(() => types().includes(SUBSCRIBE));
    await store.removePerson("juan");
    source.phonesChanged();
    await waitFor(() => types().includes(UNSUBSCRIBE));
    expect(where()).toBeUndefined();
  });

  it("keeps phone sensors when a box with the same name goes offline", async () => {
    await source.addPhone("Juan", PHONE_KEY);
    await store.addBox(stored("juan", "Juan", "Den"));
    source.boxOffline("juan");
    expect(where()).toBe("unknown");
  });

  it("refuses bad and repeated keys, and gives a person from Home Assistant their key", async () => {
    await expect(source.addPhone("Juan", "nope")).rejects.toThrow(/phone key/);
    await store.addPerson("Juan", "sensor.juan_iphone_area");
    await source.addPhone("juan", PHONE_KEY);
    expect(store.people).toHaveLength(1);
    expect(source.states.get("sensor.juan_iphone_area")?.state).toBe("unknown");
    await expect(source.addPhone("Sam", PHONE_KEY)).rejects.toThrow(/someone else/);
  });

  it("names the dot and remembers the visit, and never shows the key", async () => {
    const plans = await PlanStore.open(dir);
    const history = await HistoryStore.open(dir, { keepDays: 1, visits: { minStayMs: 100, rejoinMs: 200 } });
    const server = await startBridgeServer({ port: 0, host: "127.0.0.1", bridgeName: "Kit", store, plans, history, source, publicHost: "127.0.0.1", heartbeatMs: 50 });
    source.start();
    await waitFor(connected);
    const url = `http://localhost:${server.port}/`;
    const csrf = /name="csrf" value="([^"]+)"/.exec(await (await fetch(url)).text())![1]!;
    await fetch(url, { method: "POST", body: new URLSearchParams({ csrf, action: "add-phone", name: "Juan", key: PHONE_KEY }) });
    const { floor } = addRectRoom({ ...createEmptyFloor("main", "Main", 0), widthMm: 10_000, heightMm: 8_000 }, { x: 0, y: 0, width: 4_000, height: 4_000 }, "Kitchen");
    const radar = { id: "kitchen", roomId: "kitchen", entityPrefix: "sensor.kitchen", pose: { x: 2_000, y: 40, rotationDeg: 90 }, flipX: false, rangeMm: 6_000, fovDeg: 120 };
    await plans.save(0, toSharedFloors([{ ...floor, sensors: [radar] }])!, "Test");
    let x = 300;
    const living = setInterval(() => {
      hear("kitchen.local", -50, addressFor(PHONE_KEY, 5));
      source.setState("sensor.kitchen_target_1_xy", `${(x += 5)},1800`, "kitchen");
    }, 50);
    await waitFor(() => server.model.live().tracks?.[0]?.source === "phone+radar");
    expect(server.model.live().tracks).toEqual([expect.objectContaining({ personId: "juan", roomId: "kitchen" })]);
    await new Promise((r) => setTimeout(r, 300));
    const page = await (await fetch(url)).text();
    clearInterval(living);
    expect(page).toContain("in <strong>Kitchen</strong>");
    expect(page).toContain("Kitchen Radar (-50 dBm)");
    expect(page + JSON.stringify(server.model.home())).not.toContain(PHONE_KEY);
    expect(history.count).toBeGreaterThan(0);
    await server.close();
    await history.close();
  });
});
