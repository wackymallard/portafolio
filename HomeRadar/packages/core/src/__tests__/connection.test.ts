import { describe, expect, it } from "vitest";
import { DemoConnection, type ConnectionEvent, type Scheduler } from "../connection";
import { sampleHouse } from "../fixtures/sampleHouse";
import { parseFromBridge, parseFromPhone, PROTOCOL_VERSION, toBridgeMessage, toPhoneMessage } from "../protocol";
import { can, limit, staticEntitlements } from "../entitlements";

function fakeScheduler() {
  let now = 50_000;
  let callback: (() => void) | null = null;
  const scheduler: Scheduler = {
    now: () => now,
    setInterval: (cb) => {
      callback = cb;
      return 1;
    },
    clearInterval: () => {
      callback = null;
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  return {
    scheduler,
    advance(ms: number) {
      now += ms;
      callback?.();
    },
    get running() {
      return callback !== null;
    },
  };
}

describe("DemoConnection", () => {
  it("sends the config, goes live and streams snapshots", async () => {
    const clock = fakeScheduler();
    const connection = new DemoConnection({ config: sampleHouse, scheduler: clock.scheduler });
    const events: ConnectionEvent[] = [];
    connection.subscribe((e) => events.push(e));
    await connection.connect();
    expect(events.map((e) => e.type)).toEqual(["status", "config", "status", "snapshot"]);
    expect(connection.status).toBe("live");

    clock.advance(250);
    clock.advance(250);
    const snapshots = events.filter((e) => e.type === "snapshot");
    expect(snapshots).toHaveLength(3);
    const last = snapshots[2];
    expect(last?.type === "snapshot" && last.snapshot.ts).toBe(50_500);
  });

  it("stops on disconnect and unsubscribes cleanly", async () => {
    const clock = fakeScheduler();
    const connection = new DemoConnection({ config: sampleHouse, scheduler: clock.scheduler });
    const events: ConnectionEvent[] = [];
    const unsubscribe = connection.subscribe((e) => events.push(e));
    await connection.connect();
    connection.disconnect();
    expect(clock.running).toBe(false);
    expect(connection.status).toBe("idle");
    unsubscribe();
    const count = events.length;
    await connection.connect();
    expect(events).toHaveLength(count);
  });

  it("does not fast-forward after a long pause in the background", async () => {
    const clock = fakeScheduler();
    const connection = new DemoConnection({ config: sampleHouse, scheduler: clock.scheduler });
    let ts = 0;
    connection.subscribe((e) => {
      if (e.type === "snapshot") ts = e.snapshot.ts;
    });
    await connection.connect();
    clock.advance(10 * 60_000);
    expect(ts).toBe(55_000);
  });
});

describe("protocol", () => {
  it("parses handshake messages and sealed frames", () => {
    expect(parseFromBridge(JSON.stringify({ type: "challenge", protocol: PROTOCOL_VERSION, bridgeId: "b", nonce: "n" }))).toEqual({
      type: "challenge",
      protocol: 2,
      bridgeId: "b",
      nonce: "n",
    });
    expect(parseFromBridge(JSON.stringify({ type: "auth_failed", reason: "unknown_device", message: "x" }))?.type).toBe("auth_failed");
    expect(parseFromBridge(JSON.stringify({ type: "sealed", n: "a", c: "b" }))).toEqual({ type: "sealed", n: "a", c: "b" });
    expect(parseFromPhone(JSON.stringify({ type: "auth", protocol: 2, deviceId: "d", nonce: "n", proof: "p" }))?.type).toBe("auth");
  });

  it("rejects malformed or unknown messages", () => {
    expect(parseFromBridge("not json")).toBeNull();
    expect(parseFromBridge("null")).toBeNull();
    expect(parseFromBridge(42)).toBeNull();
    expect(parseFromBridge(JSON.stringify({ type: "auth_failed", reason: "made_up" }))).toBeNull();
    expect(parseFromPhone(JSON.stringify({ type: "auth", protocol: 2, deviceId: 7 }))).toBeNull();
    expect(parseFromPhone(JSON.stringify({ type: "challenge" }))).toBeNull();
  });

  it("validates decrypted messages", () => {
    const live = {
      ts: 1,
      ha: "connected",
      people: [{ personId: "juan", state: "Kitchen", areaId: "kitchen", areaName: "Kitchen", since: 1 }],
      radars: [{ id: "sensor.kitchen_radar", available: true, updatedAt: null, targets: [{ index: 1, x: 10, y: 20 }] }],
    };
    expect(toBridgeMessage({ type: "live", live })).not.toBeNull();
    expect(toBridgeMessage({ type: "live", live: { ...live, ha: "sleeping" } })).toBeNull();
    expect(toBridgeMessage({ type: "live", live: { ...live, people: [{ personId: "juan" }] } })).toBeNull();
    expect(toBridgeMessage({ type: "home", home: { people: [], areas: [{ id: "a", name: "A" }], radars: [] } })).not.toBeNull();
    expect(toBridgeMessage({ type: "home", home: { people: [{ id: "x" }], areas: [], radars: [] } })).toBeNull();
    expect(toBridgeMessage({ type: "nope" })).toBeNull();
    expect(toPhoneMessage({ type: "ping", ts: 3 })).toEqual({ type: "ping", ts: 3 });
    expect(toPhoneMessage({ type: "ping" })).toBeNull();
  });
});

describe("entitlements", () => {
  it("gates features by tier", async () => {
    expect(can("free", "remoteAccess")).toBe(false);
    expect(can("plus", "remoteAccess")).toBe(true);
    expect(limit("family", "historyDays")).toBe(90);
    expect(await staticEntitlements().getTier()).toBe("free");
  });
});
