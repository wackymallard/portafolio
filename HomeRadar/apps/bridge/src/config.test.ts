import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, webSocketUrlFor } from "./config";

describe("webSocketUrlFor", () => {
  it("turns Home Assistant's address into its WebSocket API", () => {
    expect(webSocketUrlFor("http://homeassistant.local:8123")).toBe("ws://homeassistant.local:8123/api/websocket");
    expect(webSocketUrlFor(" https://ha.example.com/ ")).toBe("wss://ha.example.com/api/websocket");
    expect(webSocketUrlFor("homeassistant.local:8123")).toBeNull();
    expect(webSocketUrlFor("ftp://x")).toBeNull();
  });
});

describe("loadConfig", () => {
  it("treats settings left blank in .env as not set", () => {
    const config = loadConfig({
      HA_URL: "http://192.168.1.20:8123",
      HA_TOKEN: " abc ",
      BRIDGE_HOST: "",
      BRIDGE_NAME: " ",
      BRIDGE_PORT: "",
      BRIDGE_DATA_DIR: "",
      BRIDGE_PUBLIC_HOST: "",
      BRIDGE_MDNS: "",
      HISTORY_DAYS: "",
      RELAY_URL: "",
    });
    expect(config).toMatchObject({
      host: "0.0.0.0",
      bridgeName: "HomeRadar Bridge",
      port: 8099,
      publicHost: null,
      mdns: true,
      historyCapDays: null,
      relayUrl: null,
      haWebSocketUrl: "ws://192.168.1.20:8123/api/websocket",
      haToken: "abc",
      insideHomeAssistant: false,
    });
    expect(config.dataDir).toBe(resolve(import.meta.dirname, "../data"));
    expect(config.warnings).toEqual([]);
  });

  it("is not configured without a token, and warns about bad values", () => {
    const config = loadConfig({ HA_URL: "http://homeassistant.local:8123", BRIDGE_PUBLIC_HOST: "not a host!" });
    expect(config.haWebSocketUrl).toBeNull();
    expect(config.haToken).toBeNull();
    expect(config.publicHost).toBeNull();
    expect(config.warnings).toHaveLength(1);
  });

  it("reads the most days of history to keep, whatever the plan", () => {
    expect(loadConfig({ HISTORY_DAYS: "7" }).historyCapDays).toBe(7);
    const bad = loadConfig({ HISTORY_DAYS: "forever" });
    expect(bad.historyCapDays).toBeNull();
    expect(bad.warnings).toEqual([expect.stringContaining("HISTORY_DAYS")]);
    expect(loadConfig({ HISTORY_DAYS: "0" }).historyCapDays).toBeNull();
  });

  it("reads the relay to offer for remote access", () => {
    expect(loadConfig({ RELAY_URL: "https://relay.example.com/" }).relayUrl).toBe("https://relay.example.com");
    const bad = loadConfig({ RELAY_URL: "relay.example.com" });
    expect(bad.relayUrl).toBeNull();
    expect(bad.warnings).toEqual([expect.stringContaining("RELAY_URL")]);
  });
});

describe("the app's version", () => {
  it("is the same in the Home Assistant app manifest, the package and what the bridge reports", async () => {
    const { readFileSync } = await import("node:fs");
    const { BRIDGE_VERSION } = await import("./server");
    const here = import.meta.dirname;
    const manifest = /^version:\s*"([^"]+)"/m.exec(readFileSync(resolve(here, "../addon/config.yaml"), "utf8"))?.[1];
    const pkg = (JSON.parse(readFileSync(resolve(here, "../package.json"), "utf8")) as { version: string }).version;
    expect({ manifest, pkg }).toEqual({ manifest: BRIDGE_VERSION, pkg: BRIDGE_VERSION });
  });
});
