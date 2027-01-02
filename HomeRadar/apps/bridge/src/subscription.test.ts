import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  LocalBridgeConnection,
  accountIdFor,
  isAccountId,
  parsePairingLink,
  type ConnectionEvent,
  type SubscriptionInfo,
} from "@homeradar/core";
import { startNodeRelay, type NodeRelay } from "@homeradar/relay/node";
import { startFakeRevenueCat, type FakeRevenueCat } from "@homeradar/relay/testing";
import { HistoryStore } from "./history";
import { PlanStore } from "./plans";
import { startBridgeServer, type BridgeServer } from "./server";
import { BridgeStore, STORE_FILE } from "./store";
import { Subscriptions } from "./subscription";
import { UnconfiguredSource } from "./home";

const DAY = 24 * 60 * 60 * 1000;
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

const waitFor = async (check: () => boolean, ms = 4_000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("Timed out waiting");
    await new Promise((r) => setTimeout(r, 15));
  }
};

function http(port: number, path: string, form?: Record<string, string>): Promise<{ status: number; body: string; location?: string }> {
  const body = form ? new URLSearchParams(form).toString() : undefined;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path,
        method: body ? "POST" : "GET",
        headers: { host: `localhost:${port}`, ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {}) },
      },
      (res) => {
        let data = "";
        res.on("data", (c: Buffer) => (data += c.toString()));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: data, location: res.headers.location }));
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

const csrfFrom = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";
const unescapeHtml = (s: string) => s.replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)));

describe("BridgeStore account", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-account-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("makes a random account once, and keeps it secret", async () => {
    const store = await BridgeStore.open(dir);
    expect(isAccountId(store.accountId)).toBe(true);
    expect((await BridgeStore.open(dir)).accountId).toBe(store.accountId);
    const saved = JSON.parse(await readFile(join(dir, STORE_FILE), "utf8")) as { accountSecret: string };
    expect(accountIdFor(saved.accountSecret)).toBe(store.accountId);
    // The relay is given the same secret as its token, so it works out the same account.
    const remote = await store.enableRemote("https://relay.example.com");
    expect(accountIdFor(remote.token)).toBe(store.accountId);
  });

  it("uses a bridge's existing relay token as its account secret (bridges from milestone 6 and 7)", async () => {
    const token = "dG9rZW4tdG9rZW4tdG9rZW4tdG9rZW4tdG9rZW4tMTIzNA";
    await writeFile(
      join(dir, STORE_FILE),
      JSON.stringify({ version: 1, bridgeId: "abcdefghijklmnop", people: [], devices: [], remote: { url: "https://r.example.com", relayId: "relay-id-1234567890", token, enabled: true } }),
    );
    const store = await BridgeStore.open(dir);
    expect(store.accountId).toBe(accountIdFor(token));
    expect(store.remote?.token).toBe(token);
    expect(store.plan).toBeNull();
  });
});

describe("Subscriptions", () => {
  let dir: string;
  let clock: number;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-plan-"));
    clock = Date.UTC(2027, 0, 15, 12);
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("follows a plan from bought to ended to trimmed", async () => {
    const store = await BridgeStore.open(dir);
    const subscriptions = new Subscriptions(store, { now: () => clock });
    const changes: SubscriptionInfo[] = [];
    subscriptions.on("change", (info) => changes.push(info));
    expect(subscriptions.info()).toMatchObject({ status: "free", keepDays: 1, shownDays: 1, accountId: store.accountId });

    expect(await subscriptions.report({ tier: "pro", expiresAt: clock + 30 * DAY, renews: false }, "phone")).toBe(true);
    expect(changes.at(-1)).toMatchObject({ status: "active", tier: "pro", keepDays: 90, shownDays: 90 });
    // Saying the same again changes nothing.
    expect(await subscriptions.report({ tier: "pro", expiresAt: clock + 30 * DAY, renews: false }, "relay")).toBe(false);
    // It's remembered.
    expect((await BridgeStore.open(dir)).plan).toMatchObject({ tier: "pro", expiresAt: clock + 30 * DAY });

    clock += 31 * DAY;
    expect(subscriptions.check()).toBe(true);
    expect(changes.at(-1)).toMatchObject({ status: "ended", tier: "free", plan: "pro", keepDays: 90, shownDays: 1 });
    clock += 6 * DAY;
    expect(subscriptions.check()).toBe(true);
    expect(changes.at(-1)).toMatchObject({ status: "free", keepDays: 1 });
    subscriptions.stop();
  });

  it("still waits 7 days when the store suddenly has no plan (a refund, or Restore on another bridge)", async () => {
    const store = await BridgeStore.open(dir);
    const subscriptions = new Subscriptions(store, { now: () => clock });
    await subscriptions.report({ tier: "plus", expiresAt: clock + 20 * DAY, renews: true }, "phone");
    clock += 2 * DAY;
    expect(await subscriptions.report({ tier: "free", expiresAt: null, renews: false }, "relay")).toBe(true);
    expect(subscriptions.info()).toMatchObject({ status: "ended", plan: "plus", expiresAt: clock, renews: false, keepDays: 30, shownDays: 1, deleteAt: clock + 7 * DAY });
    // Hearing it again doesn't push the deletion back.
    clock += DAY;
    expect(await subscriptions.report({ tier: "free", expiresAt: null, renews: false }, "phone")).toBe(false);
    expect(subscriptions.info().deleteAt).toBe(clock - DAY + 7 * DAY);
    clock += 6 * DAY;
    subscriptions.check();
    expect(subscriptions.info()).toMatchObject({ status: "free", keepDays: 1 });
    subscriptions.stop();
  });

  it("never keeps more than the bridge's limit", async () => {
    const store = await BridgeStore.open(dir);
    const subscriptions = new Subscriptions(store, { capDays: 14, now: () => clock });
    await subscriptions.report({ tier: "plus", expiresAt: null, renews: false }, "phone");
    expect(subscriptions.info()).toMatchObject({ keepDays: 14 });
    subscriptions.stop();
  });
});

describe("plans on the bridge", () => {
  let dir: string;
  let server: BridgeServer;
  let store: BridgeStore;
  let history: HistoryStore;
  let subscriptions: Subscriptions;
  const connections: LocalBridgeConnection[] = [];

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-plans-"));
    store = await BridgeStore.open(dir);
    subscriptions = new Subscriptions(store);
    history = await HistoryStore.open(dir, { keepDays: subscriptions.state().keepDays });
    server = await startBridgeServer({
      port: 0,
      host: "127.0.0.1",
      bridgeName: "Test bridge",
      store,
      plans: await PlanStore.open(dir),
      history,
      source: new UnconfiguredSource(),
      publicHost: "127.0.0.1",
      subscriptions,
    });
  });

  afterEach(async () => {
    for (const c of connections.splice(0)) c.disconnect();
    await server.close();
    await history.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function pair(action: "pair" | "pair-screen" = "pair") {
    const page = await http(server.port, "/");
    const created = await http(server.port, "/", { csrf: csrfFrom(page.body), action });
    const qr = unescapeHtml((await http(server.port, `/${String(created.location).replace(/^\.\//, "")}`)).body);
    const link = action === "pair" ? /<code id="link">([^<]+)<\/code>/.exec(qr)![1]! : decodeURIComponent(/\/app\/dashboard#pair=([^<\s"]+)/.exec(qr)![1]!);
    const credentials = parsePairingLink(link)!;
    const events: ConnectionEvent[] = [];
    const connection = new LocalBridgeConnection({ credentials, floors: [], random, socketFactory: (url) => new WebSocket(url) });
    connections.push(connection);
    connection.subscribe((e) => events.push(e));
    await connection.connect();
    await waitFor(() => connection.bridge.subscription !== null);
    return { connection, events };
  }

  it("tells phones the plan, takes a phone's purchase, and tells everyone", async () => {
    const phone = await pair();
    const other = await pair();
    expect(phone.connection.bridge.subscription).toMatchObject({ status: "free", accountId: store.accountId, shownDays: 1 });

    // Free: the setup page offers the plans.
    let page = await http(server.port, "/");
    expect(page.body).toContain("<strong>Free</strong>");
    expect(page.body).toContain(store.accountId);

    // A report about another bridge's account is ignored.
    phone.connection.reportSubscription({ accountId: accountIdFor("someone else"), tier: "pro", expiresAt: null, renews: false });
    await new Promise((r) => setTimeout(r, 150));
    expect(subscriptions.state().status).toBe("free");

    const expiresAt = Date.now() + 30 * DAY;
    expect(phone.connection.reportSubscription({ accountId: store.accountId, tier: "plus", expiresAt, renews: true })).toBe(true);
    await waitFor(() => other.connection.bridge.subscription?.status === "active");
    expect(other.connection.bridge.subscription).toMatchObject({ tier: "plus", keepDays: 30, shownDays: 30, renews: true, expiresAt });
    expect(history.keepDays).toBe(30);
    page = await http(server.port, "/");
    expect(page.body).toContain("<strong>Plus</strong>, renews");
  });

  it("shows phones only the last 24 hours on Free", async () => {
    const phone = await pair();
    const now = Date.now();
    const answer = await phone.connection.history(now - 2 * DAY, now);
    expect(answer).toMatchObject({ ok: true, keepDays: 1 });
    if (!answer.ok) return;
    expect(answer.shownFrom).toBeGreaterThan(now - DAY - 5_000);
    expect(answer.shownFrom).toBeLessThanOrEqual(Date.now() - DAY);
    // A day that's entirely older: nothing.
    const old = await phone.connection.history(now - 3 * DAY, now - 2 * DAY);
    expect(old).toMatchObject({ ok: true, visits: [] });
  });

  it("doesn't take a wall screen's word for it", async () => {
    const screen = await pair("pair-screen");
    screen.connection.reportSubscription({ accountId: store.accountId, tier: "pro", expiresAt: null, renews: false });
    await new Promise((r) => setTimeout(r, 150));
    expect(subscriptions.state().status).toBe("free");
  });
});

describe("plans and the shared relay", () => {
  let dir: string;
  let server: BridgeServer;
  let store: BridgeStore;
  let history: HistoryStore;
  let subscriptions: Subscriptions;
  let relay: NodeRelay;
  let rc: FakeRevenueCat;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-shared-relay-"));
    rc = await startFakeRevenueCat();
    relay = await startNodeRelay({ plans: { secret: rc.secret, apiUrl: rc.url, recheckFreeMs: 0 } });
    store = await BridgeStore.open(dir);
    subscriptions = new Subscriptions(store);
    history = await HistoryStore.open(dir, { keepDays: 1 });
    server = await startBridgeServer({
      port: 0,
      host: "127.0.0.1",
      bridgeName: "Test bridge",
      store,
      plans: await PlanStore.open(dir),
      history,
      source: new UnconfiguredSource(),
      publicHost: "127.0.0.1",
      subscriptions,
      defaultRelayUrl: relay.url,
      relayClient: { pingMs: 200, deadAfterMs: 1_500, maxRetryMs: 500 },
    });
  });

  afterEach(async () => {
    await server.close();
    await history.close();
    await relay.close();
    await rc.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("waits for a plan, connects as soon as one is reported, and takes the relay's word on it", async () => {
    // The setup page offers the shared relay.
    let page = await http(server.port, "/");
    expect(page.body).toContain(`value="${relay.url}"`);
    expect(page.body).toContain("comes with Plus and Pro");
    await http(server.port, "/", { csrf: csrfFrom(page.body), action: "remote-on", url: relay.url });
    await waitFor(() => server.remote.status.state === "needs_plan");
    page = await http(server.port, "/");
    expect(page.body).toContain("waiting for a plan");

    // Someone buys Plus in the app: RevenueCat knows, and the phone tells the bridge.
    const expiresAt = Date.now() + 30 * DAY;
    rc.set(store.accountId, { plus: { expiresAt } });
    await subscriptions.report({ tier: "plus", expiresAt, renews: true }, "phone");
    await waitFor(() => server.remote.status.state === "connected");

    // The relay says what RevenueCat has, which the bridge keeps (here: a renewal moved the date).
    const renewed = expiresAt + 30 * DAY;
    rc.set(store.accountId, { plus: { expiresAt: renewed } });
    await relay.recheck(store.remote!.relayId);
    await waitFor(() => store.plan?.expiresAt === renewed);
    expect(subscriptions.state()).toMatchObject({ status: "active", tier: "plus", keepDays: 30 });
  });
});
