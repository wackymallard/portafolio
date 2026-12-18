import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { accountIdFor } from "@homeradar/core/subscription";
import { startNodeRelay, type NodeRelay } from "../node";
import { PLAN_REQUIRED, nextCheckAt, PLAN_CHECK_MS } from "../plans";
import { BRIDGE_OFFLINE } from "../room";
import { startFakeRevenueCat, type FakeRevenueCat } from "../testing/fakeRevenueCat";

const RELAY_ID = "cGxhbnMtcmVsYXktaWQtMTIz";
const TOKEN = "dG9rZW4tdG9rZW4tdG9rZW4tdG9rZW4tdG9rZW4tMTIzNA";
const DAY = 24 * 60 * 60 * 1000;

let relay: NodeRelay | null = null;
let rc: FakeRevenueCat | null = null;
const open: WebSocket[] = [];

afterEach(async () => {
  for (const ws of open.splice(0)) ws.terminate();
  await relay?.close();
  await rc?.close();
  relay = null;
  rc = null;
});

function connect(path: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(`${relay!.url.replace("http", "ws")}${path}`, { headers });
  open.push(ws);
  const state = { received: [] as string[], closed: null as number | null, refused: null as number | null, body: "" };
  ws.on("message", (data) => state.received.push(data.toString()));
  ws.on("close", (code) => (state.closed = code));
  ws.on("unexpected-response", (_req, res) => {
    res.on("data", (c: Buffer) => (state.body += c.toString()));
    state.refused = res.statusCode ?? 0;
  });
  ws.on("error", () => {});
  const until = async (check: () => boolean) => {
    const deadline = Date.now() + 2000;
    while (!check()) {
      if (Date.now() > deadline) throw new Error("Timed out");
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  return { ws, state, until };
}

const bridge = () => connect(`/bridge/${RELAY_ID}`, { "x-homeradar-token": TOKEN });
const phone = () => connect(`/phone/${RELAY_ID}`);

async function start() {
  rc = await startFakeRevenueCat();
  relay = await startNodeRelay({ plans: { secret: rc.secret, apiUrl: rc.url } });
}

describe("plan checks on the shared relay", () => {
  it("turns away a bridge without Plus or Pro, and tells its phones why", async () => {
    await start();
    const b = bridge();
    await b.until(() => b.state.refused !== null);
    expect(b.state.refused).toBe(402);
    // It asked about the account that goes with the bridge's token, nothing else.
    expect(rc!.asked).toEqual([accountIdFor(TOKEN)]);
    const p = phone();
    await p.until(() => p.state.closed !== null);
    expect(p.state.closed).toBe(PLAN_REQUIRED);
  });

  it("lets a paid bridge in and tells it what RevenueCat said", async () => {
    await start();
    const expiresAt = Date.now() + 20 * DAY;
    rc!.set(accountIdFor(TOKEN), { pro: { expiresAt } });
    const b = bridge();
    await b.until(() => b.state.received.length > 0);
    expect(JSON.parse(b.state.received[0]!)).toEqual({ t: "plan", d: { tier: "pro", expiresAt, renews: true } });
    expect(relay!.plan(RELAY_ID)).toMatchObject({ accountId: accountIdFor(TOKEN), tier: "pro" });
    // Reconnecting soon after doesn't ask RevenueCat again.
    b.ws.terminate();
    const again = bridge();
    await again.until(() => again.state.received.length > 0);
    expect(rc!.asked).toHaveLength(1);
  });

  it("closes remote access when the plan ends", async () => {
    await start();
    rc!.set(accountIdFor(TOKEN), { plus: { expiresAt: Date.now() + DAY, renews: false } });
    const b = bridge();
    await b.until(() => b.state.received.length > 0);
    const p = phone();
    await b.until(() => b.state.received.length > 1);
    rc!.set(accountIdFor(TOKEN), { plus: { expiresAt: Date.now() - 1000, renews: false } });
    await relay!.recheck(RELAY_ID);
    await b.until(() => b.state.closed !== null);
    expect(b.state.closed).toBe(PLAN_REQUIRED);
    expect(JSON.parse(b.state.received.at(-1)!)).toMatchObject({ t: "plan", d: { tier: "plus", renews: false } });
    await p.until(() => p.state.closed !== null);
    expect(p.state.closed).toBe(PLAN_REQUIRED);
  });

  it("says so when it can't check, and keeps going on a recent answer", async () => {
    await start();
    rc!.fail(500);
    const b = bridge();
    await b.until(() => b.state.refused !== null);
    expect(b.state.refused).toBe(503);
    rc!.fail(null);
    rc!.set(accountIdFor(TOKEN), { plus: { expiresAt: null } });
    const ok = bridge();
    await ok.until(() => ok.state.received.length > 0);
    // RevenueCat goes down while connected: the bridge stays, on the answer it had.
    rc!.fail(503);
    await relay!.recheck(RELAY_ID);
    expect(ok.state.closed).toBeNull();
  });

  it("checks nothing without a RevenueCat key (your own relay)", async () => {
    rc = await startFakeRevenueCat();
    relay = await startNodeRelay();
    const b = bridge();
    await b.until(() => b.ws.readyState === WebSocket.OPEN);
    const p = phone();
    await b.until(() => b.state.received.length > 0);
    expect(JSON.parse(b.state.received[0]!).t).toBe("open");
    expect(rc.asked).toEqual([]);
    b.ws.terminate();
    await p.until(() => p.state.closed !== null);
    expect(p.state.closed).toBe(BRIDGE_OFFLINE);
  });

  it("looks again every few hours, and just after a plan is due to end", () => {
    const base = { accountId: accountIdFor(TOKEN), tier: "plus" as const, renews: true, checkedAt: 1_000_000 };
    expect(nextCheckAt({ ...base, expiresAt: null })).toBe(1_000_000 + PLAN_CHECK_MS);
    expect(nextCheckAt({ ...base, expiresAt: 1_000_000 + 60_000 })).toBe(1_000_000 + 120_000);
  });
});
