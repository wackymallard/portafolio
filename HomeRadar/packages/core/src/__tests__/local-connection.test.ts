import { describe, expect, it } from "vitest";
import {
  LocalBridgeConnection,
  type ConnectionEvent,
  type Scheduler,
  type WebSocketLike,
} from "../connection/index";
import { addRectRoom, createEmptyFloor } from "../plan/editor";
import {
  SecureChannel,
  computeProof,
  decodeDeviceKey,
  deriveSessionKey,
  generateDeviceKey,
  randomId,
  randomToken,
  verifyProof,
  type BridgeCredentials,
  type HandshakeContext,
} from "../secure/index";
import type { BridgeHome, BridgeLive } from "../home/types";
import type { Track } from "../plan/presence";
import type { Floor } from "../plan/types";

const random = (n: number): Uint8Array => {
  const bytes = new Uint8Array(n);
  (globalThis as unknown as { crypto: { getRandomValues(b: Uint8Array): void } }).crypto.getRandomValues(bytes);
  return bytes;
};

class ManualScheduler implements Scheduler {
  t = 1_000_000;
  private seq = 0;
  private timers = new Map<number, { at: number; cb: () => void; every?: number }>();
  now = () => this.t;
  setTimeout = (cb: () => void, ms: number) => {
    const id = ++this.seq;
    this.timers.set(id, { at: this.t + ms, cb });
    return id;
  };
  setInterval = (cb: () => void, ms: number) => {
    const id = ++this.seq;
    this.timers.set(id, { at: this.t + ms, cb, every: ms });
    return id;
  };
  clearTimeout = (id: unknown) => {
    this.timers.delete(id as number);
  };
  clearInterval = (id: unknown) => {
    this.timers.delete(id as number);
  };
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      let next: [number, { at: number; cb: () => void; every?: number }] | undefined;
      for (const entry of this.timers) if (entry[1].at <= end && (!next || entry[1].at < next[1].at)) next = entry;
      if (!next) break;
      const [id, timer] = next;
      this.t = timer.at;
      if (timer.every) timer.at += timer.every;
      else this.timers.delete(id);
      timer.cb();
    }
    this.t = end;
  }
}

class FakeSocket implements WebSocketLike {
  sent: string[] = [];
  closed = false;
  onopen: WebSocketLike["onopen"] = null;
  onmessage: WebSocketLike["onmessage"] = null;
  onclose: WebSocketLike["onclose"] = null;
  onerror: WebSocketLike["onerror"] = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  receive(message: unknown) {
    this.onmessage?.({ data: typeof message === "string" ? message : JSON.stringify(message) });
  }
  fail() {
    this.onerror?.({});
  }
}

const credentials: BridgeCredentials = {
  bridgeId: randomId(random),
  bridgeName: "Mac bridge",
  hosts: ["192.168.1.20", "macbook.local"],
  port: 8099,
  deviceId: randomId(random),
  key: generateDeviceKey(random),
};
const key = decodeDeviceKey(credentials.key);

const home: BridgeHome = {
  people: [{ id: "juan", name: "Juan", initial: "J", color: "#4C9EFF", phoneAreaEntity: "sensor.juan_phone_area" }],
  areas: [{ id: "kitchen", name: "Kitchen" }],
  radars: [],
};

const live = (area: string | null, ts = 1_000_000): BridgeLive => ({
  ts,
  ha: "connected",
  people: [{ personId: "juan", state: area ?? "unknown", areaId: null, areaName: area, since: ts - 60_000 }],
  radars: [],
});

function floors(): Floor[] {
  let floor = { ...createEmptyFloor("main", "Main", 0), widthMm: 10000, heightMm: 8000 };
  floor = addRectRoom(floor, { x: 0, y: 0, width: 4000, height: 4000 }, "Kitchen").floor;
  floor = addRectRoom(floor, { x: 4000, y: 0, width: 4000, height: 4000 }, "Lounge").floor;
  return [floor];
}

function setup() {
  const scheduler = new ManualScheduler();
  const sockets: FakeSocket[] = [];
  const events: ConnectionEvent[] = [];
  const connection = new LocalBridgeConnection({
    credentials,
    floors: floors(),
    random,
    scheduler,
    socketFactory: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
  });
  connection.subscribe((e) => events.push(e));
  const last = () => sockets[sockets.length - 1]!;
  const statuses = () => events.filter((e) => e.type === "status").map((e) => (e.type === "status" ? e.status : ""));
  return { scheduler, sockets, events, connection, last, statuses };
}

/** Plays the bridge's side of the handshake and returns its channel. */
function acceptHandshake(socket: FakeSocket, opts: { bridgeId?: string; badServerProof?: boolean } = {}): SecureChannel {
  const serverNonce = randomToken(random);
  socket.receive({ type: "challenge", protocol: 2, bridgeId: opts.bridgeId ?? credentials.bridgeId, nonce: serverNonce });
  const auth = JSON.parse(socket.sent[socket.sent.length - 1]!) as { deviceId: string; nonce: string; proof: string };
  const ctx: HandshakeContext = { bridgeId: credentials.bridgeId, deviceId: auth.deviceId, serverNonce, clientNonce: auth.nonce };
  expect(verifyProof(key, "client", ctx, auth.proof)).toBe(true);
  const proof = opts.badServerProof ? computeProof(decodeDeviceKey(generateDeviceKey(random)), "server", ctx) : computeProof(key, "server", ctx);
  socket.receive({ type: "auth_ok", proof });
  return new SecureChannel(deriveSessionKey(key, ctx), "s2c", random);
}

describe("LocalBridgeConnection", () => {
  it("authenticates, then turns live data into a snapshot", async () => {
    const t = setup();
    await t.connection.connect();
    expect(t.last().url).toBe("ws://192.168.1.20:8099/ws");
    const bridge = acceptHandshake(t.last());
    expect(t.connection.status).toBe("live");
    t.last().receive(JSON.parse(bridge.seal({ type: "hello", bridgeId: credentials.bridgeId, bridgeName: "Juan's Mac", version: "0.2.0", protocol: 2 })));
    t.last().receive(JSON.parse(bridge.seal({ type: "home", home })));
    t.last().receive(JSON.parse(bridge.seal({ type: "live", live: live("Kitchen") })));

    const config = [...t.events].reverse().find((e) => e.type === "config");
    expect(config?.type === "config" && config.config.people.map((p) => p.name)).toEqual(["Juan"]);
    const snapshot = [...t.events].reverse().find((e) => e.type === "snapshot");
    expect(snapshot?.type === "snapshot" && snapshot.snapshot.tracks[0]).toMatchObject({ roomId: "kitchen", source: "phone" });
    expect(t.connection.bridge).toMatchObject({ bridgeName: "Juan's Mac", host: "192.168.1.20", errorCode: null });
  });

  it("shows the bridge's fused dots when it sends them, on the floors this phone knows", async () => {
    const t = setup();
    await t.connection.connect();
    const bridge = acceptHandshake(t.last());
    t.last().receive(JSON.parse(bridge.seal({ type: "home", home })));
    const juan: Track = {
      id: "person:juan",
      personId: "juan",
      floorId: "main",
      roomId: "kitchen",
      position: { x: 1200, y: 900 },
      source: "phone+radar",
      motion: { state: "still", since: 990_000 },
      held: true,
    };
    const dog: Track = { id: "unknown:3", personId: null, floorId: "main", roomId: "lounge", position: { x: 6000, y: 2000 }, source: "radar", motion: { state: "walking", since: 999_000 } };
    const elsewhere: Track = { ...dog, id: "unknown:4", floorId: "attic" };
    t.last().receive(JSON.parse(bridge.seal({ type: "live", live: { ...live("Kitchen"), tracks: [juan, dog, elsewhere] } })));
    const latest = () => {
      const e = [...t.events].reverse().find((ev) => ev.type === "snapshot");
      return e?.type === "snapshot" ? e.snapshot : undefined;
    };
    expect(latest()?.tracks).toEqual([juan, dog]);
    // Placements still say which room each phone is in (the People tab shows them).
    expect(t.connection.bridge.placements.get("juan")?.match?.room.id).toBe("kitchen");

    // The bridge's plan has Juan on a floor this phone doesn't know yet: place him by his phone's room.
    t.last().receive(JSON.parse(bridge.seal({ type: "live", live: { ...live("Kitchen"), tracks: [{ ...juan, floorId: "attic" }] } })));
    expect(latest()?.tracks).toEqual([expect.objectContaining({ personId: "juan", roomId: "kitchen", source: "phone" })]);

    // A bridge that sends malformed dots is ignored rather than trusted.
    const before = t.events.length;
    t.last().receive(JSON.parse(bridge.seal({ type: "live", live: { ...live("Kitchen"), tracks: [{ ...juan, source: "magic" }] } })));
    expect(t.events.length).toBe(before);
  });

  it("asks the bridge for history and matches the answer to the request", async () => {
    const t = setup();
    await t.connection.connect();
    const bridge = acceptHandshake(t.last());
    const hello = { type: "hello", bridgeId: credentials.bridgeId, bridgeName: "Juan's Mac", version: "0.5.0", protocol: 2 };
    // Asked before hello (the app shows "Live" as soon as the handshake ends): it waits for hello,
    // which says whether this bridge keeps history, then asks.
    const sentBefore = t.last().sent.length;
    const early = t.connection.history(0, 10);
    await Promise.resolve();
    expect(t.last().sent.length).toBe(sentBefore);
    t.last().receive(JSON.parse(bridge.seal({ ...hello, features: ["history"] })));
    expect(t.connection.bridge.features).toEqual(["history"]);
    await Promise.resolve();
    const earlyRequest = bridge.open(JSON.parse(t.last().sent[t.last().sent.length - 1]!)) as { type: string; requestId: string };
    expect(earlyRequest).toMatchObject({ type: "history_get", from: 0, to: 10 });
    t.last().receive(JSON.parse(bridge.seal({ type: "history", requestId: earlyRequest.requestId, ok: true, keepDays: 30, now: 9, visits: [], truncated: false })));
    expect(await early).toEqual({ ok: true, visits: [], keepDays: 30, now: 9, truncated: false });

    const asked = t.connection.history(1000, 2000);
    const request = bridge.open(JSON.parse(t.last().sent[t.last().sent.length - 1]!)) as { type: string; requestId: string; from: number; to: number };
    expect(request).toMatchObject({ type: "history_get", from: 1000, to: 2000 });
    const visit = { personId: "juan", floorId: "main", roomId: "kitchen", areaId: null, name: "Kitchen", start: 1500, end: null };
    // An answer to some other request is ignored.
    t.last().receive(JSON.parse(bridge.seal({ type: "history", requestId: "other", ok: true, keepDays: 30, now: 1, visits: [], truncated: false })));
    t.last().receive(JSON.parse(bridge.seal({ type: "history", requestId: request.requestId, ok: true, keepDays: 30, now: 1999, visits: [visit], truncated: false })));
    expect(await asked).toEqual({ ok: true, visits: [visit], keepDays: 30, now: 1999, truncated: false });

    // Clearing goes to the bridge; the bridge tells every phone when it's done.
    expect(t.connection.clearHistory()).toBe(true);
    expect(bridge.open(JSON.parse(t.last().sent[t.last().sent.length - 1]!))).toEqual({ type: "history_clear" });
    t.last().receive(JSON.parse(bridge.seal({ type: "history_cleared", at: 5 })));
    expect(t.events).toContainEqual({ type: "history_cleared" });
  });

  it("says when the bridge is too old for history, doesn't answer, or goes away", async () => {
    const t = setup();
    await t.connection.connect();
    let bridge = acceptHandshake(t.last());
    const hello = { type: "hello", bridgeId: credentials.bridgeId, bridgeName: "Juan's Mac", version: "0.4.0", protocol: 2 };
    t.last().receive(JSON.parse(bridge.seal(hello)));
    expect(await t.connection.history(0, 10)).toEqual({ ok: false, reason: "unsupported" });
    expect(t.connection.clearHistory()).toBe(false);

    t.last().receive(JSON.parse(bridge.seal({ ...hello, features: ["history"] })));
    const slow = t.connection.history(0, 10);
    t.scheduler.advance(10_000);
    expect(await slow).toEqual({ ok: false, reason: "timeout" });

    const dropped = t.connection.history(0, 10);
    t.last().onclose?.({});
    expect(await dropped).toEqual({ ok: false, reason: "offline" });

    // A new connection waits for the new hello before asking: not forever, and not past a drop.
    t.scheduler.advance(1_000);
    bridge = acceptHandshake(t.last());
    expect(t.connection.bridge.features).toBeNull();
    const noHello = t.connection.history(0, 10);
    t.scheduler.advance(10_000);
    expect(await noHello).toEqual({ ok: false, reason: "timeout" });
    const droppedBeforeHello = t.connection.history(0, 10);
    t.last().onclose?.({});
    expect(await droppedBeforeHello).toEqual({ ok: false, reason: "offline" });
  });

  it("never sends the device key", async () => {
    const t = setup();
    await t.connection.connect();
    acceptHandshake(t.last());
    expect(t.last().sent.join("\n")).not.toContain(credentials.key);
  });

  it("tries the .local name when the IP address doesn't answer", async () => {
    const t = setup();
    await t.connection.connect();
    t.last().fail();
    expect(t.last().url).toBe("ws://macbook.local:8099/ws");
    acceptHandshake(t.last());
    expect(t.connection.bridge.host).toBe("macbook.local");
  });

  it("treats a bridge that can't prove it has the key as an impostor", async () => {
    const t = setup();
    await t.connection.connect();
    acceptHandshake(t.last(), { badServerProof: true });
    expect(t.connection.status).not.toBe("live");
    expect(t.sockets[0]!.closed).toBe(true);
    expect(t.last().url).toBe("ws://macbook.local:8099/ws");
  });

  it("skips a different HomeRadar bridge at the same address", async () => {
    const t = setup();
    await t.connection.connect();
    t.last().receive({ type: "challenge", protocol: 2, bridgeId: randomId(random), nonce: randomToken(random) });
    expect(t.sockets).toHaveLength(2);
    expect(t.sockets[0]!.sent).toHaveLength(0);
  });

  it("stops and asks to pair again when the bridge doesn't know this phone", async () => {
    const t = setup();
    await t.connection.connect();
    t.last().receive({ type: "challenge", protocol: 2, bridgeId: credentials.bridgeId, nonce: randomToken(random) });
    t.last().receive({ type: "auth_failed", reason: "unknown_device", message: "" });
    expect(t.connection.status).toBe("error");
    expect(t.connection.bridge.errorCode).toBe("unpaired");
    // No stale positions left on screen.
    const snapshot = [...t.events].reverse().find((e) => e.type === "snapshot");
    expect(snapshot?.type === "snapshot" && snapshot.snapshot.tracks).toEqual([]);
    expect(t.connection.bridge.live).toBeNull();
    t.scheduler.advance(120_000);
    expect(t.sockets).toHaveLength(1);
  });

  it("reports an unreachable bridge and keeps retrying with backoff", async () => {
    const t = setup();
    await t.connection.connect();
    t.last().fail();
    t.last().fail();
    expect(t.connection.status).toBe("error");
    expect(t.connection.bridge.errorCode).toBe("unreachable");
    expect(t.sockets).toHaveLength(2);
    t.scheduler.advance(999);
    expect(t.sockets).toHaveLength(2);
    t.scheduler.advance(1);
    expect(t.sockets).toHaveLength(3);
    acceptHandshake(t.last());
    expect(t.connection.status).toBe("live");
    expect(t.connection.bridge.errorCode).toBeNull();
  });

  it("tries a new address straight away when the bridge is found there on the Wi-Fi", async () => {
    const t = setup();
    await t.connection.connect();
    t.last().fail();
    t.last().fail();
    expect(t.connection.bridge.errorCode).toBe("unreachable");
    expect(t.sockets).toHaveLength(2);

    const updated = t.connection.foundAt("192.168.1.42");
    expect(updated?.hosts).toEqual(["192.168.1.42", "192.168.1.20", "macbook.local"]);
    expect(updated?.key).toBe(credentials.key);
    expect(t.connection.currentCredentials.hosts[0]).toBe("192.168.1.42");
    // No waiting for the backoff.
    expect(t.sockets).toHaveLength(3);
    expect(t.last().url).toBe("ws://192.168.1.42:8099/ws");
    acceptHandshake(t.last());
    expect(t.connection.status).toBe("live");

    // An address it already knows changes nothing; at most four are kept.
    expect(t.connection.foundAt("macbook.local")).toBeNull();
    t.connection.foundAt("192.168.1.43");
    expect(t.connection.foundAt("192.168.1.44")?.hosts).toEqual(["192.168.1.44", "192.168.1.43", "192.168.1.42", "192.168.1.20"]);
    expect(t.sockets).toHaveLength(3);
  });

  it("gives up on a silent address after the connect timeout", async () => {
    const t = setup();
    await t.connection.connect();
    t.scheduler.advance(6_000);
    expect(t.sockets[0]!.closed).toBe(true);
    expect(t.last().url).toBe("ws://macbook.local:8099/ws");
  });

  it("reconnects when a live connection drops or goes quiet", async () => {
    const t = setup();
    await t.connection.connect();
    acceptHandshake(t.last());
    t.last().onclose?.({});
    expect(t.connection.status).toBe("connecting");
    t.scheduler.advance(500);
    expect(t.sockets).toHaveLength(2);
    acceptHandshake(t.last());
    expect(t.connection.status).toBe("live");
    // Nothing arrives for a long time: assume the connection is dead.
    t.scheduler.advance(40_000);
    expect(t.sockets[1]!.closed).toBe(true);
  });

  it("sends encrypted pings", async () => {
    const t = setup();
    await t.connection.connect();
    const bridge = acceptHandshake(t.last());
    t.scheduler.advance(10_000);
    const frame = JSON.parse(t.last().sent[t.last().sent.length - 1]!) as { type: string; n: string; c: string };
    expect(frame.type).toBe("sealed");
    expect(bridge.open(frame as never)).toMatchObject({ type: "ping" });
  });

  it("drops the connection on a tampered frame", async () => {
    const t = setup();
    await t.connection.connect();
    acceptHandshake(t.last());
    t.last().receive({ type: "sealed", n: randomToken(random, 24), c: randomToken(random, 40) });
    expect(t.sockets[0]!.closed).toBe(true);
  });

  it("redraws when the plan changes, without reconnecting", async () => {
    const t = setup();
    await t.connection.connect();
    const bridge = acceptHandshake(t.last());
    t.last().receive(JSON.parse(bridge.seal({ type: "home", home })));
    t.last().receive(JSON.parse(bridge.seal({ type: "live", live: live("Lounge") })));
    expect(t.connection.bridge.placements.get("juan")?.match?.room.name).toBe("Lounge");
    const renamed = floors().map((f) => ({ ...f, rooms: f.rooms.map((r) => (r.name === "Lounge" ? { ...r, name: "Den" } : r)) }));
    t.connection.setFloors(renamed);
    expect(t.connection.bridge.placements.get("juan")?.match).toBeNull();
    expect(t.sockets).toHaveLength(1);
  });

  it("disconnects cleanly", async () => {
    const t = setup();
    await t.connection.connect();
    acceptHandshake(t.last());
    t.connection.disconnect();
    expect(t.connection.status).toBe("idle");
    expect(t.last().closed).toBe(true);
    t.scheduler.advance(60_000);
    expect(t.sockets).toHaveLength(1);
  });
});

describe("LocalBridgeConnection with remote access (milestone 6)", () => {
  const relay = { url: "https://homeradar-relay.example.workers.dev", relayId: "Rk9vQmFyQmF6UXV4MTIzNA" };

  function setupRemote(opts: { allowLan?: boolean; withRelay?: boolean; staleAfterMs?: number } = {}) {
    const scheduler = new ManualScheduler();
    const sockets: FakeSocket[] = [];
    const events: ConnectionEvent[] = [];
    const connection = new LocalBridgeConnection({
      credentials: opts.withRelay === false ? credentials : { ...credentials, relay },
      floors: floors(),
      random,
      scheduler,
      allowLan: opts.allowLan,
      staleAfterMs: opts.staleAfterMs,
      socketFactory: (url) => {
        const socket = new FakeSocket(url);
        sockets.push(socket);
        return socket;
      },
    });
    connection.subscribe((e) => events.push(e));
    const last = () => sockets[sockets.length - 1]!;
    return { scheduler, sockets, events, connection, last };
  }

  const closeWith = (socket: FakeSocket, code: number) => socket.onclose?.({ code });

  it("goes through the relay when the bridge doesn't answer at home", async () => {
    const t = setupRemote();
    await t.connection.connect();
    // Away from home, a home address may just hang: it gets 3 s, not 6.
    t.scheduler.advance(3_000);
    expect(t.sockets[0]!.closed).toBe(true);
    t.last().fail();
    expect(t.last().url).toBe("wss://homeradar-relay.example.workers.dev/phone/Rk9vQmFyQmF6UXV4MTIzNA");
    acceptHandshake(t.last());
    expect(t.connection.status).toBe("live");
    expect(t.connection.bridge.route).toBe("relay");
    expect(t.connection.bridge.host).toBe("homeradar-relay.example.workers.dev");
  });

  it("starts with the relay next time, and moves back home when the bridge answers there", async () => {
    // (The fake bridge sends nothing here, so don't let the connection count it as gone quiet.)
    const t = setupRemote({ staleAfterMs: 3_600_000 });
    await t.connection.connect();
    t.last().fail();
    t.last().fail();
    acceptHandshake(t.last());
    // The connection drops (phone changed network): the relay worked last, so it goes first.
    t.last().fail();
    t.scheduler.advance(500);
    expect(t.last().url).toContain("wss://");
    const viaRelay = t.last();
    acceptHandshake(viaRelay);
    // Every minute it knocks on a home address.
    const before = t.sockets.length;
    t.scheduler.advance(60_000);
    expect(t.sockets).toHaveLength(before + 1);
    const probe = t.last();
    expect(probe.url).toBe("ws://192.168.1.20:8099/ws");
    // Some other bridge at that address: stay on the relay.
    probe.receive({ type: "challenge", protocol: 2, bridgeId: randomId(random), nonce: randomToken(random) });
    expect(probe.closed).toBe(true);
    expect(viaRelay.closed).toBe(false);
    // Next minute it tries the .local name, and this bridge answers.
    t.scheduler.advance(60_000);
    const probe2 = t.last();
    expect(probe2.url).toBe("ws://macbook.local:8099/ws");
    probe2.receive({ type: "challenge", protocol: 2, bridgeId: credentials.bridgeId, nonce: randomToken(random) });
    expect(viaRelay.closed).toBe(true);
    expect(t.connection.status).toBe("connecting");
    expect(t.last().url).toBe("ws://macbook.local:8099/ws");
    expect(t.last()).not.toBe(probe2);
    acceptHandshake(t.last());
    expect(t.connection.bridge.route).toBe("local");
    // No more knocking once home.
    const count = t.sockets.length;
    t.scheduler.advance(180_000);
    expect(t.sockets).toHaveLength(count);
  });

  it("says when the bridge isn't connected to the relay", async () => {
    const t = setupRemote();
    await t.connection.connect();
    t.last().fail();
    t.last().fail();
    closeWith(t.last(), 4004);
    expect(t.connection.status).toBe("error");
    expect(t.connection.bridge.errorCode).toBe("unreachable");
    expect(t.connection.bridge.error).toBe("Can't reach the bridge at home, and it isn't connected to the relay right now.");
    expect(t.connection.bridge.route).toBeNull();
  });

  it("uses only the relay on a page that can't open home sockets", async () => {
    const t = setupRemote({ allowLan: false });
    await t.connection.connect();
    expect(t.sockets).toHaveLength(1);
    expect(t.last().url).toMatch(/^wss:\/\//);
    closeWith(t.last(), 4004);
    expect(t.connection.bridge.error).toBe("Your bridge isn't connected to the relay right now. Is it running, with remote access on?");
    t.scheduler.advance(1_000);
    acceptHandshake(t.last());
    // Never knocks on home addresses, even when it has to reconnect.
    t.scheduler.advance(300_000);
    expect(t.sockets.length).toBeGreaterThan(2);
    expect(t.sockets.every((s) => s.url.startsWith("wss://"))).toBe(true);
  });

  it("learns the relay from the bridge, and forgets it when remote access is turned off", async () => {
    const t = setupRemote({ withRelay: false });
    await t.connection.connect();
    const channel = acceptHandshake(t.last());
    t.last().receive(channel.seal({ type: "hello", bridgeId: credentials.bridgeId, bridgeName: "Mac bridge", version: "0.6.0", protocol: 2, features: ["history"], relay }));
    expect(t.events.filter((e) => e.type === "relay")).toEqual([{ type: "relay", relay }]);
    expect(t.connection.currentCredentials.relay).toEqual(relay);
    // The same again: nothing new to save.
    t.last().receive(channel.seal({ type: "hello", bridgeId: credentials.bridgeId, bridgeName: "Mac bridge", version: "0.6.0", protocol: 2, relay }));
    expect(t.events.filter((e) => e.type === "relay")).toHaveLength(1);
    // Away from home now, the relay is tried after the home addresses.
    t.last().fail();
    t.scheduler.advance(500);
    t.last().fail();
    t.last().fail();
    expect(t.last().url).toBe("wss://homeradar-relay.example.workers.dev/phone/Rk9vQmFyQmF6UXV4MTIzNA");
    const channel2 = acceptHandshake(t.last());
    t.last().receive(channel2.seal({ type: "hello", bridgeId: credentials.bridgeId, bridgeName: "Mac bridge", version: "0.6.0", protocol: 2, relay: null }));
    expect(t.events.filter((e) => e.type === "relay").at(-1)).toEqual({ type: "relay", relay: null });
    expect(t.connection.currentCredentials.relay).toBeUndefined();
  });

  it("leaves the relay alone when an older bridge doesn't mention it", async () => {
    const t = setupRemote();
    await t.connection.connect();
    const channel = acceptHandshake(t.last());
    t.last().receive(channel.seal({ type: "hello", bridgeId: credentials.bridgeId, bridgeName: "Mac bridge", version: "0.5.0", protocol: 2 }));
    expect(t.events.some((e) => e.type === "relay")).toBe(false);
    expect(t.connection.currentCredentials.relay).toEqual(relay);
  });
});
