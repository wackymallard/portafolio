import { findDashboard } from "./dashboard";
import { startBoxFinder } from "./boxes/finder";
import { DirectSource } from "./boxes/source";
import { readBoxProgram } from "./boxes/updates";
import { loadConfig } from "./config";
import { HomeAssistantClient } from "./ha/client";
import { HistoryStore } from "./history";
import { UnconfiguredSource, type HomeSource } from "./home";
import { advertise } from "./mdns";
import { PlanStore } from "./plans";
import { BRIDGE_VERSION, startBridgeServer } from "./server";
import { printSetupCode } from "./setupCode";
import { BridgeStore } from "./store";
import { Subscriptions } from "./subscription";

const log = (message: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);

const config = loadConfig();
for (const warning of config.warnings) log(`Warning: ${warning}`);

const store = await BridgeStore.open(config.dataDir);
if (process.argv.includes("--setup-code")) {
  try {
    await printSetupCode(store, config, process.argv.includes("--new"));
    process.exit(0);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
const plans = await PlanStore.open(config.dataDir);
// The plan decides how long history is kept (HISTORY_DAYS, if set, is the most).
const subscriptions = new Subscriptions(store, { capDays: config.historyCapDays, log });
const history = await HistoryStore.open(config.dataDir, { keepDays: subscriptions.state().keepDays, log });

let source: HomeSource;
const finder = config.standalone ? startBoxFinder(log) : null;
if (config.standalone) {
  await store.ensureSetupSecret();
  const boxes = new DirectSource(store, { log, finder });
  boxes.start();
  source = boxes;
  log(`Standalone: talking to ${store.boxes.length} room box${store.boxes.length === 1 ? "" : "es"} directly, without Home Assistant`);
} else if (config.haWebSocketUrl && config.haToken) {
  const client = new HomeAssistantClient({ url: config.haWebSocketUrl, token: config.haToken, log });
  client.on("status", (status, message) => log(`Home Assistant: ${status}${message ? ` — ${message}` : ""}`));
  client.start();
  source = client;
} else {
  source = new UnconfiguredSource();
  log("Home Assistant isn't configured: set HA_URL and HA_TOKEN in .env (or run as an add-on).");
}

const webDir = findDashboard(process.env.BRIDGE_WEB_DIR || undefined);

const server = await startBridgeServer({
  port: config.port,
  host: config.host,
  bridgeName: config.bridgeName,
  store,
  plans,
  history,
  source,
  publicHost: config.publicHost,
  insideHomeAssistant: config.insideHomeAssistant,
  haLabel: config.haLabel,
  webDir,
  log,
  subscriptions,
  defaultRelayUrl: config.relayUrl,
  phoneKeyCommand: config.phoneKeyCommand,
  boxWifiCommand: config.boxWifiCommand,
  kitSocket: config.kitSocket,
  boxProgram: config.boxProgramDir ? await readBoxProgram(config.boxProgramDir, log) : null,
});

const stopAdvertising = config.mdns ? advertise({ name: config.bridgeName, port: server.port, bridgeId: store.bridgeId, log }) : null;

log(`HomeRadar Bridge ${BRIDGE_VERSION} on port ${server.port}`);
log(
  config.insideHomeAssistant
    ? "Setup page: open HomeRadar in Home Assistant's sidebar."
    : `Setup page: http://localhost:${server.port} (opens on this computer only)`,
);
// The token is never printed, only whether there is one.
if (!config.standalone) log(`Home Assistant: ${config.haLabel}; token ${config.haToken ? "present" : "absent"}`);
const plan = subscriptions.state();
log(`Plan: ${plan.plan ? `${plan.plan}${plan.status === "ended" ? " (ended)" : ""}` : "free"}; activity history kept for ${plan.keepDays === 1 ? "24 hours" : `${plan.keepDays} days`}`);
log(webDir ? `Wall-screen dashboard: http://<this computer>:${server.port}/app/dashboard` : "Wall-screen dashboard: not built (pnpm --filter @homeradar/mobile build:dashboard)");
log(store.remote?.enabled ? `Remote access: on (${store.remote.url})` : "Remote access: off");

const shutdown = async () => {
  log("Shutting down");
  if (source instanceof HomeAssistantClient) source.stop();
  if (source instanceof DirectSource) await source.stop();
  finder?.stop();
  await stopAdvertising?.();
  await server.close();
  await history.close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
