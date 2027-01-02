import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { startNodeRelay, type NodeRelay } from "../node";
import { BRIDGE_OFFLINE, MAX_PHONES, parseBridgeEnvelope, parseRelayPath, REPLACED } from "../room";

const RELAY_ID = "aGVsbG8tcmVsYXktaWQtMTIz";
const TOKEN = "dG9rZW4tdG9rZW4tdG9rZW4tdG9rZW4tdG9rZW4tMTIzNA";

let relay: NodeRelay | null = null;
const open: WebSocket[] = [];

afterEach(async () => {
  for (const ws of open.splice(0)) ws.terminate();
  await relay?.close();
  relay = null;
});

/** A socket that records what it receives and how it closed. */
function connect(path: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(`${relay!.url.replace("http", "ws")}${path}`, { headers });
  open.push(ws);
  const received: string[] = [];
  let closed: { code: number; reason: string } | null = null;
  let refused: number | null = null;
  const waiters: (() => void)[] = [];
  const wake = () => waiters.splice(0).forEach((w) => w());
  ws.on("message", (data) => {
    received.push(data.toString());
    wake();
  });
  ws.on("close", (code, reason) => {
    closed = { code, reason: reason.toString() };
    wake();
  });
  ws.on("unexpected-response", (_req, res) => {
    refused = res.statusCode ?? 0;
    wake();
  });
  ws.on("error", () => wake());
  const until = async (check: () => boolean, what: string) => {
    const deadline = Date.now() + 2000;
    while (!check()) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
  };
  return {
    ws,
    received,
    get closed() {
      return closed;
    },
    get refused() {
      return refused;
    },
    opened: () => until(() => ws.readyState === WebSocket.OPEN || closed !== null || refused !== null, "open"),
    next: async () => {
      const count = received.length;
      await until(() => received.length > count, "a message");
      return received[received.length - 1]!;
    },
    nextJson: async () => JSON.parse(await (async () => {
      const count = received.length;
      await until(() => received.length > count, "a message");
      return received[received.length - 1]!;
    })()) as Record<string, string>,
    waitClosed: () => until(() => closed !== null, "close"),
    waitRefused: () => until(() => refused !== null, "refusal"),
  };
}

const bridge = (token = TOKEN) => connect(`/bridge/${RELAY_ID}`, { "x-homeradar-token": token });
const phone = () => connect(`/phone/${RELAY_ID}`);

describe("relay", () => {
  it("tells a phone when the bridge isn't connected", async () => {
    relay = await startNodeRelay();
    const p = phone();
    await p.waitClosed();
    expect(p.closed!.code).toBe(BRIDGE_OFFLINE);
  });

  it("passes messages both ways without reading them", async () => {
    relay = await startNodeRelay();
    const b = bridge();
    await b.opened();
    const p = phone();
    const opened = await b.nextJson();
    expect(opened.t).toBe("open");
    const conn = opened.c!;
    p.ws.send('{"type":"auth","x":1}');
    expect(await b.nextJson()).toEqual({ t: "msg", c: conn, d: '{"type":"auth","x":1}' });
    b.ws.send(JSON.stringify({ t: "msg", c: conn, d: '{"type":"sealed","n":"abc"}' }));
    expect(await p.next()).toBe('{"type":"sealed","n":"abc"}');
    // Envelopes for nobody, or junk, are dropped.
    b.ws.send(JSON.stringify({ t: "msg", c: "000000000000", d: "lost" }));
    b.ws.send("not json");
    b.ws.send(JSON.stringify({ t: "close", c: conn }));
    await p.waitClosed();
    expect(p.closed!.code).toBe(1000);
    expect(p.received).toEqual(['{"type":"sealed","n":"abc"}']);
  });

  it("tells the bridge when a phone leaves, and answers its pings", async () => {
    relay = await startNodeRelay();
    const b = bridge();
    await b.opened();
    const p = phone();
    const conn = (await b.nextJson()).c;
    p.ws.close();
    expect(await b.nextJson()).toEqual({ t: "close", c: conn });
    b.ws.send("ping");
    expect(await b.next()).toBe("pong");
  });

  it("lets only the bridge that claimed a relay ID use it", async () => {
    relay = await startNodeRelay();
    const missing = connect(`/bridge/${RELAY_ID}`);
    await missing.waitRefused();
    expect(missing.refused).toBe(401);
    const first = bridge();
    await first.opened();
    const other = bridge("b3RoZXItYnJpZGdlLW90aGVyLWJyaWRnZS1vdGhlci0x");
    await other.waitRefused();
    expect(other.refused).toBe(403);
    expect(first.ws.readyState).toBe(WebSocket.OPEN);
    expect(connect("/phone/short").ws).toBeDefined();
  });

  it("replaces the bridge's old connection and sends its phones to reconnect", async () => {
    relay = await startNodeRelay();
    const old = bridge();
    await old.opened();
    const p = phone();
    await old.next();
    const again = bridge();
    await again.opened();
    await old.waitClosed();
    await p.waitClosed();
    expect(old.closed!.code).toBe(REPLACED);
    expect(p.closed!.code).toBe(BRIDGE_OFFLINE);
    // The old connection closing doesn't disturb phones of the new one.
    const p2 = phone();
    expect((await again.nextJson()).t).toBe("open");
    await new Promise((r) => setTimeout(r, 100));
    expect(p2.closed).toBeNull();
  });

  it("closes phones when the bridge drops", async () => {
    relay = await startNodeRelay();
    const b = bridge();
    await b.opened();
    const p = phone();
    await b.next();
    relay.dropBridge(RELAY_ID);
    await p.waitClosed();
    expect(p.closed!.code).toBe(BRIDGE_OFFLINE);
    expect(relay.bridgeConnected(RELAY_ID)).toBe(false);
  });

  it("limits how many phones one bridge can have", async () => {
    relay = await startNodeRelay();
    const b = bridge();
    await b.opened();
    const phones = Array.from({ length: MAX_PHONES }, () => phone());
    for (const p of phones) await p.opened();
    const extra = phone();
    await extra.waitClosed();
    expect(extra.closed!.code).toBe(4008);
    expect(relay.phoneCount(RELAY_ID)).toBe(MAX_PHONES);
  });
});

describe("relay addresses and envelopes", () => {
  it("accepts only long random relay IDs", () => {
    expect(parseRelayPath(`/bridge/${RELAY_ID}`)).toEqual({ role: "bridge", relayId: RELAY_ID });
    expect(parseRelayPath(`/phone/${RELAY_ID}`)).toEqual({ role: "phone", relayId: RELAY_ID });
    expect(parseRelayPath("/phone/short")).toBeNull();
    expect(parseRelayPath(`/phone/${RELAY_ID}/x`)).toBeNull();
    expect(parseRelayPath(`/admin/${RELAY_ID}`)).toBeNull();
    expect(parseRelayPath("/phone/../../etc/passwd/xxxxxxxx")).toBeNull();
  });

  it("checks the bridge's envelopes", () => {
    expect(parseBridgeEnvelope('{"t":"msg","c":"0123456789ab","d":"x"}')).toEqual({ t: "msg", c: "0123456789ab", d: "x" });
    expect(parseBridgeEnvelope('{"t":"close","c":"0123456789ab"}')).toEqual({ t: "close", c: "0123456789ab" });
    expect(parseBridgeEnvelope('{"t":"msg","c":"0123456789ab","d":5}')).toBeNull();
    expect(parseBridgeEnvelope('{"t":"msg","c":"nope","d":"x"}')).toBeNull();
    expect(parseBridgeEnvelope('{"t":"open","c":"0123456789ab"}')).toBeNull();
    expect(parseBridgeEnvelope("[1]")).toBeNull();
  });
});
