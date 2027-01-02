import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { BRIDGE_WS_PATH, PROTOCOL_VERSION, placesFromLive, type SubscriptionInfo } from "@homeradar/core";
import { WebSocketServer } from "ws";
import { handleAdmin, type AdminContext } from "./admin";
import { PairingDesk } from "./approvals";
import { BoxJoinDesk } from "./boxes/join";
import { DirectSource } from "./boxes/source";
import { BoxUpdates, type BoxProgramFile } from "./boxes/updates";
import { PhoneKeyDesk } from "./phones/capture";
import { BridgeSetup } from "./setup";
import { ClientHub } from "./clients";
import { DASHBOARD_PREFIX, serveDashboard } from "./dashboard";
import type { HistoryStore } from "./history";
import { HomeModel, type HomeSource } from "./home";
import type { PlanStore } from "./plans";
import { pairingHosts } from "./network";
import { RemoteAccess, type RelayClientOptions } from "./relay";
import type { BridgeStore } from "./store";
import type { Subscriptions } from "./subscription";
import { KitSystem } from "./system";

export const BRIDGE_VERSION = "0.9.0";

export interface BridgeServerOptions {
  port: number;
  host: string;
  bridgeName: string;
  store: BridgeStore;
  plans: PlanStore;
  source: HomeSource;
  /** Activity history; without it the bridge keeps none and says so in hello. */
  history?: HistoryStore;
  /** Address to put in pairing links instead of the detected ones. */
  publicHost?: string | null;
  insideHomeAssistant?: boolean;
  haLabel?: string;
  log?: (message: string) => void;
  /** For tests: faster live updates. */
  heartbeatMs?: number;
  /** The built dashboard (see findDashboard); null if it isn't built. */
  webDir?: string | null;
  /** For tests: relay connection timing. */
  relayClient?: Partial<RelayClientOptions>;
  /** The household's plan (milestone 8). Without it, history isn't limited by a plan (older tests). */
  subscriptions?: Subscriptions;
  /** Relay offered on the setup page (RELAY_URL / relay_url). */
  defaultRelayUrl?: string | null;
  /** Gets phones' keys over Bluetooth (phones/capture.ts); null: this computer can't. */
  phoneKeyCommand?: readonly string[] | null;
  /** Gives kit boxes their Wi-Fi over Bluetooth (boxes/join.ts); null: this computer can't. */
  boxWifiCommand?: readonly string[] | null;
  /** The newest program for kit boxes (boxes/updates.ts). */
  boxProgram?: BoxProgramFile | null;
  /** Where the kit card's own program listens (system.ts); null: not a kit's card. */
  kitSocket?: string | null;
}

export interface BridgeServer {
  port: number;
  model: HomeModel;
  hub: ClientHub;
  remote: RemoteAccess;
  /** Phones asking to pair, waiting for Approve on the setup page. */
  pairings: PairingDesk;
  close(): Promise<void>;
}

/**
 * HTTP + WebSocket server.
 *   GET  /health  JSON status, safe to expose (no names or data)
 *   GET  /        setup page (this computer or Home Assistant's sidebar only)
 *   POST /        setup page actions
 *   GET  /app/... the wall-screen dashboard's files (no data in them)
 *   WS   /ws      paired phones: challenge, auth, then encrypted home, live, the shared plan and history;
 *                 or a phone asking to pair, until it's approved on the setup page
 * With remote access on, phones away from home reach the same hub through
 * the bridge's own connection out to the relay (relay.ts).
 */
export async function startBridgeServer(options: BridgeServerOptions): Promise<BridgeServer> {
  const log = options.log ?? (() => {});
  const model = new HomeModel(options.store, options.source, {
    plans: options.plans,
    ...(options.heartbeatMs ? { heartbeatMs: options.heartbeatMs } : {}),
  });
  const history = options.history ?? null;
  // Every live update says which room each household member is in: that's the history.
  if (history) model.on("live", (live) => history.observe(live.ts, placesFromLive(model.floors, options.store.people, live)));
  let remote: RemoteAccess | null = null;
  const pairings = new PairingDesk();
  let actualPort = options.port;
  const subscriptions = options.subscriptions ?? null;
  const source = options.source;
  let setup: BridgeSetup | null = null;
  let phoneKeys: PhoneKeyDesk | null = null;
  let joins: BoxJoinDesk | null = null;
  const kit = options.kitSocket && source instanceof DirectSource ? new KitSystem(options.kitSocket, log) : null;
  kit?.start();
  if (source instanceof DirectSource) {
    phoneKeys = new PhoneKeyDesk(
      options.phoneKeyCommand ?? null,
      async (name, key) => {
        await source.addPhone(name, key);
        model.refresh();
      },
      log,
    );
    joins = new BoxJoinDesk({ command: options.boxWifiCommand ?? null, source, store: options.store, log });
    setup = new BridgeSetup({
      store: options.store,
      source,
      model,
      history,
      pairings,
      phoneKeys,
      joins,
      updates: new BoxUpdates({ source, store: options.store, program: options.boxProgram ?? null, log }),
      kit,
      deviceRemoved: (id) => hub.closeDevice(id),
      ownersChanged: () => hub.helloAgain(),
    });
  }
  const hub: ClientHub = new ClientHub(options.store, model, options.plans, history, {
    bridgeName: options.bridgeName,
    version: BRIDGE_VERSION,
    log,
    relay: () => remote?.info() ?? null,
    ...(subscriptions ? { subscriptions } : {}),
    ...(setup ? { setup } : {}),
    pairing: {
      desk: pairings,
      hosts: () => pairingHosts(options.publicHost ?? null),
      port: () => actualPort,
    },
  });
  remote = new RemoteAccess(options.store, hub, log, {
    ...options.relayClient,
    // The relay asks RevenueCat about this bridge's plan, and says what it found.
    ...(subscriptions ? { onPlan: (report) => void subscriptions.report(report, "relay") } : {}),
  });
  const onSubscription = (info: SubscriptionInfo) => {
    void history?.setKeepDays(info.keepDays);
    hub.subscriptionChanged(info);
    // A plan arrived: if the relay was waiting for one, don't make it wait an hour.
    if (info.status === "active") remote?.retryNow();
  };
  subscriptions?.on("change", onSubscription);
  const webDir = options.webDir ?? null;
  const admin: Omit<AdminContext, "port"> = {
    store: options.store,
    plans: options.plans,
    history,
    model,
    hub,
    bridgeName: options.bridgeName,
    version: BRIDGE_VERSION,
    publicHost: options.publicHost ?? null,
    insideHomeAssistant: options.insideHomeAssistant ?? false,
    haLabel: options.haLabel ?? "Home Assistant",
    csrf: randomBytes(24).toString("base64url"),
    remote,
    dashboardAvailable: webDir !== null,
    pairings,
    subscriptions,
    defaultRelayUrl: options.defaultRelayUrl ?? null,
  };

  const http = createServer((req, res) => {
    route(req, res).catch((error: Error) => {
      log(`Request failed: ${error.message}`);
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
      res.end("Something went wrong.");
    });
  });
  // Big enough for one encrypted piece of a picture (64 KB → about 117 KB) or a large plan.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 });
  http.on("upgrade", (req, socket, head) => {
    if ((req.url ?? "").split("?")[0] !== BRIDGE_WS_PATH) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => hub.handle(ws, req.socket.remoteAddress ?? "?"));
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? "/").split("?")[0];
    if (path === "/health" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: true, version: BRIDGE_VERSION, protocol: PROTOCOL_VERSION, homeAssistant: options.source.status }));
      return;
    }
    if (path === "/") {
      await handleAdmin(req, res, { ...admin, port: actualPort });
      return;
    }
    if (path === DASHBOARD_PREFIX || path?.startsWith(`${DASHBOARD_PREFIX}/`)) {
      await serveDashboard(req, res, webDir, path);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(options.port, options.host, () => resolve());
  });
  actualPort = (http.address() as AddressInfo).port;
  remote.start();
  subscriptions?.start();

  return {
    port: actualPort,
    model,
    hub,
    remote,
    pairings,
    close: async () => {
      phoneKeys?.cancel();
      joins?.cancel();
      kit?.stop();
      subscriptions?.stop();
      subscriptions?.off("change", onSubscription);
      remote.stop();
      model.stop();
      hub.closeAll();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
