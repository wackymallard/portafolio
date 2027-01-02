import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import {
  LocalBridgeConnection,
  PairRequestError,
  claimBridge,
  encodeSetupLink,
  newSetupSecret,
  parseSetupLink,
  requestPairing,
  type PairingInfo,
  type SetupCode,
} from "@homeradar/core";
import { ConnectionRefusedError, EncryptionKeyInvalidError, type EspHomeClient, type EspHomeClientOptions } from "esphome-client";
import { DirectSource } from "./boxes/source";
import { RELAY_REMOTE } from "./clients";
import { HistoryStore } from "./history";
import { PlanStore } from "./plans";
import { startBridgeServer, type BridgeServer } from "./server";
import { BridgeStore, STORE_FILE } from "./store";

const BOX_KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
const PHONE_KEY = "ec0234a357c8ad05341010a60a397d9b";

const waitFor = async (check: () => boolean, ms = 4_000) => {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const socketFactory = (url: string) => new WebSocket(url);

/** A helper that says these lines, then waits for its input to close like the real one. */
const helper = (...events: object[]) => [
  process.execPath,
  "-e",
  `${events.map((e) => `console.log(${JSON.stringify(JSON.stringify(e))})`).join(";")};process.stdin.resume()`,
];

describe("setting up from a phone", () => {
  let dir: string;
  let store: BridgeStore;
  let server: BridgeServer;
  let history: HistoryStore;
  let source: DirectSource;
  const phones: LocalBridgeConnection[] = [];

  const createClient = (o: EspHomeClientOptions): EspHomeClient => {
    const handlers = new Map<string, (x: never) => void>();
    return {
      on: (event: string, handler: (x: never) => void) => void handlers.set(event, handler),
      connect: async () => {
        if (o.host !== "kitchen.local") throw new ConnectionRefusedError("refused", "ECONNREFUSED");
        if (o.psk !== BOX_KEY) throw new EncryptionKeyInvalidError("bad key");
      },
      deviceInfo: () => ({ name: "kitchen-radar", friendlyName: "Kitchen Radar", macAddress: "06:35:69:AB:F6:79" }),
      getEntitiesWithIds: () => [{ key: 1, type: "text_sensor", name: "Target 1 XY", id: "x" }],
      bluetooth: { available: false },
      disconnect: () => undefined,
      disconnectAsync: async () => undefined,
    } as unknown as EspHomeClient;
  };

  const start = async (phoneKeyCommand: string[] | null = null) => {
    server = await startBridgeServer({
      port: 0,
      host: "127.0.0.1",
      bridgeName: "Kit",
      store,
      plans: await PlanStore.open(dir),
      history,
      source,
      publicHost: "127.0.0.1",
      heartbeatMs: 50,
      phoneKeyCommand,
    });
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-setup-"));
    store = await BridgeStore.open(dir);
    await store.ensureSetupSecret();
    history = await HistoryStore.open(dir, { keepDays: 1 });
    source = new DirectSource(store, { createClient, retryMs: 20 });
  });
  afterEach(async () => {
    for (const phone of phones.splice(0)) phone.disconnect();
    await server.close();
    await source.stop();
    await history.close();
    await rm(dir, { recursive: true, force: true });
  });

  const code = (): SetupCode => ({ bridgeId: store.bridgeId, hosts: ["127.0.0.1"], port: server.port, secret: store.setupSecret! });
  const claim = (setup: SetupCode) => claimBridge(setup, { random, socketFactory, label: "iPhone" }).result;
  const connect = async (credentials: PairingInfo) => {
    const phone = new LocalBridgeConnection({ credentials, floors: [], random, socketFactory });
    phones.push(phone);
    await phone.connect();
    await waitFor(() => phone.bridge.features !== null);
    return phone;
  };
  const owner = async () => {
    const phone = await connect(await claim(code()));
    phone.watchSetup(true);
    await waitFor(() => phone.bridge.setup !== null);
    return phone;
  };
  const askToPair = async () => {
    let shown = "";
    const request = requestPairing({ host: "127.0.0.1", port: server.port, random, socketFactory, label: "iPad", onCode: (c) => (shown = c) });
    request.result.catch(() => undefined);
    await waitFor(() => shown !== "");
    return { result: request.result, shown };
  };

  it("makes the first phone with the code an owner, and the code works once", async () => {
    await start();
    const used = code();
    expect(parseSetupLink(encodeSetupLink(used))).toEqual(used);
    const phone = await owner();
    expect(phone.bridge.features).toEqual(["history", "direct", "setup"]);
    expect(phone.bridge.setup!.devices).toEqual([expect.objectContaining({ label: "iPhone", owner: true, you: true })]);
    expect(store.setupSecret).toBeNull();
    expect(await readFile(join(dir, STORE_FILE), "utf8")).not.toContain(used.secret);
    await expect(claim(used)).rejects.toMatchObject({ code: "setup_code" });
    // Starting again doesn't make a new one while there's an owner.
    await store.ensureSetupSecret();
    expect(store.setupSecret).toBeNull();
  });

  it("keeps the code when a phone paired but never connected, and then forgets that phone", async () => {
    await start();
    const lost = await claim(code());
    const second = await claim(code());
    expect(store.findDevice(lost.deviceId)).toBeUndefined();
    await connect(second);
    expect(store.devices().map((d) => d.id)).toEqual([second.deviceId]);
  });

  it("refuses a wrong code, and never shows such a phone as asking to pair", async () => {
    await start();
    await expect(claim({ ...code(), secret: newSetupSecret(random) })).rejects.toMatchObject({ code: "setup_code" });
    expect(server.pairings.list()).toEqual([]);
    expect(store.devices()).toEqual([]);
    await expect(claim({ ...code(), bridgeId: "another-bridge" })).rejects.toMatchObject({ code: "unreachable" });
  });

  it("isn't fooled by something between the phone and the bridge", async () => {
    await start();
    // Passes the phone's proof on inside its own exchange with the real bridge.
    const { newPairKeys, newPairNonce, pairCommitment, pairSealKey, sealPairing } = await import("@homeradar/core");
    const middle = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((r) => middle.once("listening", r));
    const verdicts: string[] = [];
    middle.on("connection", (toPhone) => {
      const keys = newPairKeys(random);
      const nonce = newPairNonce(random);
      let phonePub = "";
      let phoneNonce = "";
      const toBridge = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
      const own = newPairKeys(random);
      toBridge.on("open", () => toBridge.send(JSON.stringify({ type: "pair_hello", protocol: 2, pub: own.pub, setup: true })));
      toBridge.on("message", (raw) => {
        const m = JSON.parse(String(raw)) as { type: string };
        if (m.type === "pair_commit") toBridge.send(JSON.stringify({ type: "pair_nonce", nonce: newPairNonce(random) }));
        if (m.type === "pair_denied" || m.type === "pair_approved") verdicts.push(m.type);
      });
      toPhone.on("message", (raw) => {
        const m = JSON.parse(String(raw)) as { type: string; pub: string; nonce: string };
        if (m.type === "pair_hello") {
          phonePub = m.pub;
          toPhone.send(JSON.stringify({ type: "pair_commit", pub: keys.pub, commit: pairCommitment(keys.pub, phonePub, nonce) }));
        } else if (m.type === "pair_nonce") {
          phoneNonce = m.nonce;
          setTimeout(() => toPhone.send(JSON.stringify({ type: "pair_reveal", nonce })), 50);
        } else {
          toBridge.send(String(raw));
          // And makes up a pairing of its own for the phone, without the secret.
          const info = { bridgeId: store.bridgeId, bridgeName: "Kit", hosts: ["127.0.0.1"], port: 1, deviceId: "made-up-device", key: Buffer.alloc(32, 1).toString("base64url") };
          const transcript = { phonePub, bridgePub: keys.pub, phoneNonce, bridgeNonce: nonce };
          toPhone.send(JSON.stringify({ type: "pair_approved", ...sealPairing(pairSealKey(keys.secretKey, phonePub, transcript), info, random) }));
        }
      });
    });
    const error = await claim({ ...code(), port: (middle.address() as { port: number }).port }).catch((e: unknown) => e);
    expect((error as PairRequestError).code).toBe("tampered");
    await waitFor(() => verdicts.length > 0);
    expect(verdicts).toEqual(["pair_denied"]);
    expect(store.devices()).toEqual([]);
    for (const c of middle.clients) c.terminate();
    middle.close();
  });

  it("adds and removes boxes and people, and says what's wrong", async () => {
    await start();
    const phone = await owner();
    expect(await phone.setup({ do: "add_box", address: "nowhere.local", key: BOX_KEY, room: "Kitchen" })).toMatchObject({ ok: false, message: expect.stringMatching(/Couldn't reach/) as string });
    expect(await phone.setup({ do: "add_box", address: "kitchen.local", key: BOX_KEY, room: "Kitchen" })).toEqual({ ok: true, message: "" });
    await waitFor(() => phone.bridge.setup!.boxes[0]?.status === "connected");
    expect(phone.bridge.setup!.boxes).toEqual([{ id: "kitchen_radar", name: "Kitchen Radar", room: "Kitchen", host: "kitchen.local", status: "connected", version: null, update: null }]);
    expect((await phone.setup({ do: "add_phone_key", name: "Juan", key: PHONE_KEY })).ok).toBe(true);
    expect(phone.bridge.setup!.people).toEqual([expect.objectContaining({ name: "Juan", hasKey: true, room: null, heardBy: [] })]);
    expect(JSON.stringify(phone.bridge)).not.toMatch(new RegExp(`${PHONE_KEY}|${BOX_KEY.slice(0, 20)}`));
    await phone.setup({ do: "remove_box", id: "kitchen_radar" });
    await phone.setup({ do: "remove_person", id: "juan" });
    expect(phone.bridge.setup).toMatchObject({ boxes: [], people: [] });
    expect(store.people).toEqual([]);
  });

  it("lets an owner approve another phone, which can only look until it's made an owner too", async () => {
    await start();
    const phone = await owner();
    const asking = await askToPair();
    await waitFor(() => phone.bridge.setup!.requests.length === 1);
    expect(phone.bridge.setup!.requests[0]).toMatchObject({ label: "iPad", code: asking.shown });
    expect((await phone.setup({ do: "approve", id: phone.bridge.setup!.requests[0]!.id })).ok).toBe(true);
    const credentials = await asking.result;
    const second = await connect(credentials);
    expect(second.bridge.features).not.toContain("setup");
    second.watchSetup(true);
    expect(await second.setup({ do: "remove_person", id: "x" })).toMatchObject({ ok: false, message: expect.stringMatching(/can't change/) as string });
    expect(second.bridge.setup).toBeNull();

    expect(await phone.setup({ do: "set_owner", id: store.devices()[0]!.id, owner: false })).toMatchObject({ ok: false });
    expect((await phone.setup({ do: "set_owner", id: credentials.deviceId, owner: true })).ok).toBe(true);
    await waitFor(() => second.bridge.setup !== null);
    // The new owner takes over, and the first phone is cut off.
    const first = second.bridge.setup!.devices.find((d) => !d.you)!;
    expect((await second.setup({ do: "remove_device", id: first.id })).ok).toBe(true);
    await waitFor(() => phone.status !== "live");
    expect(await second.setup({ do: "remove_device", id: credentials.deviceId })).toMatchObject({ ok: false });
  });

  it("lets nobody set up through the relay", async () => {
    await start();
    const credentials = await claim(code());
    (await connect(credentials)).disconnect();
    // The same phone, as the relay passes it on.
    const relayed = new WebSocketServer({ port: 0, host: "127.0.0.1" });
    await new Promise((r) => relayed.once("listening", r));
    relayed.on("connection", (ws) => server.hub.handle(ws, RELAY_REMOTE));
    const phone = await connect({ ...credentials, port: (relayed.address() as { port: number }).port });
    expect(phone.bridge.features).toEqual(["history", "direct"]);
    expect((await phone.setup({ do: "remove_person", id: "x" })).ok).toBe(false);
    phone.disconnect();
    relayed.close();
  });

  it("shows the setup code on the setup page, and a new one once the last owner is removed", async () => {
    await start();
    const page = async (path = "") => (await fetch(`http://localhost:${server.port}/${path}`)).text();
    expect(await page("?setup")).toContain(store.setupSecret!);
    expect(await page()).not.toContain(store.setupSecret!);
    await owner();
    const html = await page();
    expect(html).toContain("can change settings");
    const csrf = /name="csrf" value="([^"]+)"/.exec(html)![1]!;
    await fetch(`http://localhost:${server.port}/`, { method: "POST", body: new URLSearchParams({ csrf, action: "remove-device", id: store.devices()[0]!.id }) });
    expect(store.setupSecret).not.toBeNull();
  });

  it("gets a phone's key over Bluetooth and links it to the person", async () => {
    await start(helper({ event: "ready", name: "HomeRadar 4821" }, { event: "key", irk: PHONE_KEY }));
    const phone = await owner();
    expect(phone.bridge.setup!.capture).toBe("idle");
    expect((await phone.setup({ do: "capture_start", name: " " })).ok).toBe(false);
    expect((await phone.setup({ do: "capture_start", name: "Juan" })).ok).toBe(true);
    await waitFor(() => (phone.bridge.setup!.capture as { stage: string }).stage === "done");
    expect(phone.bridge.setup!.people).toEqual([expect.objectContaining({ name: "Juan", hasKey: true })]);
    expect(store.people[0]!.phoneKey).toBe(PHONE_KEY);
    expect(JSON.stringify(phone.bridge)).not.toContain(PHONE_KEY);
    await phone.setup({ do: "capture_cancel" });
    expect(phone.bridge.setup!.capture).toBe("idle");
  });

  it("says what to tap, explains a failure, and can be cancelled", async () => {
    await start(helper({ event: "ready", name: "HomeRadar 4821" }));
    const phone = await owner();
    await phone.setup({ do: "capture_start", name: "Juan" });
    await waitFor(() => (phone.bridge.setup!.capture as { stage: string }).stage === "waiting");
    expect(phone.bridge.setup!.capture).toMatchObject({ deviceName: "HomeRadar 4821", name: "Juan" });
    expect(await phone.setup({ do: "capture_start", name: "Sam" })).toMatchObject({ ok: false });
    await phone.setup({ do: "capture_cancel" });
    expect(phone.bridge.setup!.capture).toBe("idle");
    await server.close();
    await start(helper({ event: "error", code: "no_bluetooth" }));
    await waitFor(() => phone.status !== "live");
    const again = await connect({ ...(await claimAgain()), port: server.port });
    again.watchSetup(true);
    await again.setup({ do: "capture_start", name: "Juan" });
    await waitFor(() => again.bridge.setup !== null && (again.bridge.setup.capture as { stage?: string }).stage === "failed");
    expect((again.bridge.setup!.capture as { message: string }).message).toMatch(/Bluetooth is off or missing/);
  });
  const claimAgain = async () => {
    await store.ensureSetupSecret(true);
    return claim(code());
  };
});
