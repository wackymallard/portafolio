import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A pretend RevenueCat REST API for tests: GET /v1/subscribers/<app user id>
 * answers with whatever entitlements were set for that ID, in RevenueCat's
 * shape, and only to the right secret key.
 */

export interface FakeEntitlement {
  /** Epoch ms, or null for a purchase that doesn't end. */
  expiresAt: number | null;
  /** False once the customer turned off auto-renew. */
  renews?: boolean;
}

export interface FakeRevenueCat {
  url: string;
  secret: string;
  /** The app user IDs asked about, in order. */
  asked: string[];
  set(appUserId: string, entitlements: Record<string, FakeEntitlement>): void;
  /** Answer every request with this HTTP status instead (e.g. 500), or null to answer normally. */
  fail(status: number | null): void;
  close(): Promise<void>;
}

export async function startFakeRevenueCat(secret = "sk_test_fake_secret"): Promise<FakeRevenueCat> {
  const customers = new Map<string, Record<string, FakeEntitlement>>();
  const asked: string[] = [];
  let failing: number | null = null;
  const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

  const server = createServer((req, res) => {
    const match = /^\/v1\/subscribers\/([^/?]+)$/.exec(req.url ?? "");
    if (req.method !== "GET" || !match) return void res.writeHead(404).end();
    if (req.headers.authorization !== `Bearer ${secret}`) return void res.writeHead(401).end('{"code":7225,"message":"Invalid API key."}');
    if (failing !== null) return void res.writeHead(failing).end();
    const id = decodeURIComponent(match[1]!);
    asked.push(id);
    const entitlements: Record<string, unknown> = {};
    const subscriptions: Record<string, unknown> = {};
    for (const [name, e] of Object.entries(customers.get(id) ?? {})) {
      const product = `homeradar_${name}_monthly`;
      entitlements[name] = { expires_date: iso(e.expiresAt), grace_period_expires_date: null, product_identifier: product, purchase_date: iso(Date.now() - 86_400_000) };
      subscriptions[product] = {
        expires_date: iso(e.expiresAt),
        unsubscribe_detected_at: e.renews === false ? iso(Date.now()) : null,
        billing_issues_detected_at: null,
        store: "app_store",
      };
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ request_date_ms: Date.now(), subscriber: { original_app_user_id: id, entitlements, subscriptions, non_subscriptions: {} } }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    secret,
    asked,
    set: (id, entitlements) => customers.set(id, entitlements),
    fail: (status) => {
      failing = status;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
