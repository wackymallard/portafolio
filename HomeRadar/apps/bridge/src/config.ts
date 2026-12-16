import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_BRIDGE_PORT } from "@homeradar/core";

export type BridgeMode = "demo" | "homeassistant";

export interface BridgeConfig {
  mode: BridgeMode;
  port: number;
  host: string;
  bridgeName: string;
  /** Home Assistant base URL, e.g. http://homeassistant.local:8123 (milestone 2). */
  haUrl: string | null;
  /** Never logged. From the Supervisor when running as an add-on, else from .env. */
  haToken: string | null;
  /** Where the add-on keeps its state. /data inside Home Assistant. */
  dataDir: string;
}

const ADDON_OPTIONS = "/data/options.json";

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

  const insideHomeAssistant = Boolean(env.SUPERVISOR_TOKEN);
  const mode = String(options.mode ?? env.BRIDGE_MODE ?? "demo") as BridgeMode;
  const port = Number(options.port ?? env.BRIDGE_PORT ?? DEFAULT_BRIDGE_PORT);

  return {
    mode: mode === "homeassistant" ? "homeassistant" : "demo",
    port: Number.isInteger(port) && port > 0 && port < 65_536 ? port : DEFAULT_BRIDGE_PORT,
    host: env.BRIDGE_HOST ?? "0.0.0.0",
    bridgeName: String(options.name ?? env.BRIDGE_NAME ?? "HomeRadar Bridge"),
    haUrl: insideHomeAssistant ? "http://supervisor/core" : env.HA_URL || null,
    haToken: insideHomeAssistant ? env.SUPERVISOR_TOKEN! : env.HA_TOKEN || null,
    dataDir: insideHomeAssistant ? "/data" : resolve(import.meta.dirname ?? ".", "../data"),
  };
}
