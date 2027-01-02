import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_BRIDGE_PORT, isValidHost, normalizeRelayUrl } from "@homeradar/core";

export interface BridgeConfig {
  port: number;
  host: string;
  bridgeName: string;
  /** Home Assistant's WebSocket API, or null when not configured. */
  haWebSocketUrl: string | null;
  /** For display only. */
  haLabel: string;
  /** Never logged. From the Supervisor inside Home Assistant, else HA_TOKEN in .env. */
  haToken: string | null;
  insideHomeAssistant: boolean;
  /** Talk to the room boxes directly, without Home Assistant (BRIDGE_STANDALONE=true). */
  standalone: boolean;
  /** Where the bridge keeps bridge.json. /data inside Home Assistant. */
  dataDir: string;
  /** Put this address in pairing links instead of the detected ones. */
  publicHost: string | null;
  mdns: boolean;
  /**
   * The most days of activity history to keep, whatever the plan (1 to 365);
   * null: as many as the plan gives (Free 1, Plus 30, Pro 90).
   */
  historyCapDays: number | null;
  /** The relay offered on the setup page when turning on remote access; null: type one in. */
  relayUrl: string | null;
  /**
   * The program that gets a phone's key over Bluetooth (phones/capture.ts) and
   * its arguments, or null. It needs administrator rights, so it's off until set.
   */
  phoneKeyCommand: string[] | null;
  /** Gives kit boxes their Wi-Fi over Bluetooth (BRIDGE_BOX_WIFI_COMMAND). */
  boxWifiCommand: string[] | null;
  /** The newest program for kit boxes (BRIDGE_BOX_PROGRAM_DIR). */
  boxProgramDir: string | null;
  /** On a kit's card: the socket of the program that looks after the Raspberry Pi (BRIDGE_KIT_SOCKET). */
  kitSocket: string | null;
  warnings: string[];
}

const ADDON_OPTIONS = "/data/options.json";

/** http://homeassistant.local:8123 → ws://homeassistant.local:8123/api/websocket */
export function webSocketUrlFor(haUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(haUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const base = `${url.protocol === "https:" ? "wss:" : "ws:"}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
  return `${base}/api/websocket`;
}

/**
 * Settings come from, in order: the add-on's options (Home Assistant UI),
 * environment variables, the monorepo's .env file (development only).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const rootEnv = resolve(import.meta.dirname ?? ".", "../../../.env");
  if (existsSync(rootEnv)) {
    try {
      process.loadEnvFile(rootEnv);
    } catch {
      // Unreadable .env: carry on with what's in the environment.
    }
  }

  let options: Record<string, unknown> = {};
  if (existsSync(ADDON_OPTIONS)) {
    try {
      options = JSON.parse(readFileSync(ADDON_OPTIONS, "utf8")) as Record<string, unknown>;
    } catch {
      options = {};
    }
  }

  const warnings: string[] = [];
  // A setting left blank in .env (e.g. "BRIDGE_DATA_DIR=") counts as not set.
  const setting = (value: unknown): string | undefined =>
    value === undefined || value === null || String(value).trim() === "" ? undefined : String(value).trim();
  const insideHomeAssistant = Boolean(env.SUPERVISOR_TOKEN);
  const port = Number(setting(options.port) ?? setting(env.BRIDGE_PORT) ?? DEFAULT_BRIDGE_PORT);

  let haWebSocketUrl: string | null = null;
  let haLabel = "Home Assistant";
  let haToken: string | null = null;
  if (insideHomeAssistant) {
    haWebSocketUrl = "ws://supervisor/core/websocket";
    haLabel = "this Home Assistant";
    haToken = env.SUPERVISOR_TOKEN!;
  } else if (setting(env.HA_URL) && setting(env.HA_TOKEN)) {
    haWebSocketUrl = webSocketUrlFor(setting(env.HA_URL)!);
    haLabel = setting(env.HA_URL)!;
    haToken = setting(env.HA_TOKEN)!;
    if (!haWebSocketUrl) warnings.push(`HA_URL "${env.HA_URL}" isn't a valid http(s) address.`);
  }

  const standaloneAsked = (setting(env.BRIDGE_STANDALONE) ?? "false").toLowerCase() === "true";
  const standalone = standaloneAsked && !insideHomeAssistant;
  if (standaloneAsked && insideHomeAssistant) warnings.push("BRIDGE_STANDALONE is ignored inside Home Assistant.");
  if (standalone) {
    haWebSocketUrl = null;
    haToken = null;
    haLabel = "not used (standalone)";
  }

  const historySetting = setting(options.history_days) ?? setting(env.HISTORY_DAYS);
  let historyCapDays: number | null = null;
  if (historySetting !== undefined) {
    const days = Number(historySetting);
    if (Number.isInteger(days) && days >= 1 && days <= 365) historyCapDays = days;
    else warnings.push(`HISTORY_DAYS "${historySetting}" should be a whole number of days from 1 to 365; keeping what the plan gives.`);
  }

  const relaySetting = setting(options.relay_url) ?? setting(env.RELAY_URL);
  const relayUrl = relaySetting === undefined ? null : normalizeRelayUrl(relaySetting);
  if (relaySetting !== undefined && !relayUrl) warnings.push(`RELAY_URL "${relaySetting}" isn't an https:// address.`);

  const publicHost = setting(options.public_host) ?? setting(env.BRIDGE_PUBLIC_HOST) ?? null;
  if (publicHost && !isValidHost(publicHost)) warnings.push(`BRIDGE_PUBLIC_HOST "${publicHost}" isn't a valid host name or IPv4 address.`);

  return {
    port: Number.isInteger(port) && port > 0 && port < 65_536 ? port : DEFAULT_BRIDGE_PORT,
    host: setting(env.BRIDGE_HOST) ?? "0.0.0.0",
    bridgeName: (setting(options.name) ?? setting(env.BRIDGE_NAME) ?? "HomeRadar Bridge").slice(0, 64),
    haWebSocketUrl,
    haLabel,
    haToken,
    insideHomeAssistant,
    standalone,
    dataDir: insideHomeAssistant ? "/data" : resolve(setting(env.BRIDGE_DATA_DIR) ?? resolve(import.meta.dirname ?? ".", "../data")),
    publicHost: publicHost && isValidHost(publicHost) ? publicHost : null,
    mdns: (setting(env.BRIDGE_MDNS) ?? "true").toLowerCase() !== "false",
    historyCapDays,
    relayUrl,
    phoneKeyCommand: standalone ? (setting(env.BRIDGE_PHONE_KEY_COMMAND)?.split(/\s+/) ?? null) : null,
    boxWifiCommand: standalone ? (setting(env.BRIDGE_BOX_WIFI_COMMAND)?.split(/\s+/) ?? null) : null,
    boxProgramDir: standalone ? (setting(env.BRIDGE_BOX_PROGRAM_DIR) ?? null) : null,
    kitSocket: setting(env.BRIDGE_KIT_SOCKET) ?? null,
    warnings,
  };
}
