import { describe, expect, it } from "vitest";
import { DemoConnection, type ConnectionEvent, type Scheduler } from "../connection";
import { sampleHouse } from "../fixtures/sampleHouse";
import { encodeMessage, parseServerMessage, PROTOCOL_VERSION } from "../protocol";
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
  it("round-trips a snapshot", () => {
    const raw = encodeMessage({ type: "snapshot", snapshot: { ts: 1, tracks: [] } });
    expect(parseServerMessage(raw)).toEqual({ type: "snapshot", snapshot: { ts: 1, tracks: [] } });
  });

  it("rejects malformed or unknown messages", () => {
    expect(parseServerMessage("not json")).toBeNull();
    expect(parseServerMessage("null")).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: "nope" }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ type: "snapshot", snapshot: {} }))).toBeNull();
    expect(
      parseServerMessage(
        JSON.stringify({ type: "hello", protocol: PROTOCOL_VERSION, bridgeId: "b", bridgeName: "Pi", demo: true }),
      ),
    ).not.toBeNull();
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
