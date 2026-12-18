import { DEFAULT_BRIDGE_PORT, PROTOCOL_VERSION } from "@homeradar/core";
import { requireOptionalNativeModule, type EventSubscription } from "expo";

/**
 * Finds bridges on the home Wi-Fi with Bonjour, using the app's own native
 * module (modules/bridge-discovery). It isn't in Expo Go or the web build:
 * there `isDiscoveryAvailable()` is false and pairing falls back to typing
 * the bridge's address or scanning its QR code.
 */

export const BRIDGE_SERVICE_TYPE = "_homeradar._tcp";

export interface FoundBridge {
  /** The Bonjour name, e.g. "HomeRadar Bridge". */
  name: string;
  bridgeId: string;
  host: string;
  port: number;
  /** The bridge's protocol version; pairing needs this app's. */
  protocol: number;
  /** The bridge can pair by approving a code on its setup page (milestone 7). */
  canApprove: boolean;
}

export type DiscoveryProblem = { code: "denied" | "failed"; message: string };

type FoundEvent = { name: string; host: string; port: number; txt?: Record<string, string> };

type DiscoveryEvents = {
  onFound(event: FoundEvent): void;
  onLost(event: { name: string }): void;
  onError(event: { code?: string; message?: string }): void;
};

interface DiscoveryModule {
  start(type: string): void;
  stop(): void;
  addListener<E extends keyof DiscoveryEvents>(event: E, listener: DiscoveryEvents[E]): EventSubscription;
}

const native = requireOptionalNativeModule<DiscoveryModule>("BridgeDiscovery");

export function isDiscoveryAvailable(): boolean {
  return native !== null;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const IPV4_PATTERN = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const NAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;

/** Checks what the network said: anyone on the Wi-Fi can advertise a service. */
export function toFoundBridge(event: FoundEvent): FoundBridge | null {
  const txt = event.txt ?? {};
  const bridgeId = txt.id ?? "";
  if (!ID_PATTERN.test(bridgeId)) return null;
  const host = typeof event.host === "string" ? event.host : "";
  if (!IPV4_PATTERN.test(host) && !NAME_PATTERN.test(host)) return null;
  const port = Number(event.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const protocol = Number(txt.v);
  const name = typeof event.name === "string" ? event.name.slice(0, 60) : "HomeRadar Bridge";
  return {
    name,
    bridgeId,
    host,
    port,
    protocol: Number.isInteger(protocol) ? protocol : 0,
    canApprove: txt.pair === "approve" && protocol === PROTOCOL_VERSION,
  };
}

/** "192.168.1.20", "homeradar.local:8099" → host and port; null if it isn't an address. */
export function parseBridgeAddress(text: string): { host: string; port: number } | null {
  let value = text.trim().toLowerCase();
  value = value.replace(/^(?:https?|wss?):\/\//, "").replace(/\/.*$/, "");
  const match = /^([a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?)(?::(\d{1,5}))?$/.exec(value);
  if (!match) return null;
  const port = match[2] ? Number(match[2]) : DEFAULT_BRIDGE_PORT;
  if (port < 1 || port > 65535) return null;
  return { host: match[1]!, port };
}

type Watcher = { onChange(bridges: FoundBridge[]): void; onProblem?(problem: DiscoveryProblem): void };

const watchers = new Set<Watcher>();
const byName = new Map<string, FoundBridge>();
let subscriptions: EventSubscription[] = [];

function current(): FoundBridge[] {
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function emit() {
  const list = current();
  for (const watcher of watchers) watcher.onChange(list);
}

function startNative(module: DiscoveryModule) {
  byName.clear();
  subscriptions = [
    module.addListener("onFound", (event) => {
      const bridge = toFoundBridge(event);
      if (!bridge) return;
      byName.set(event.name, bridge);
      emit();
    }),
    module.addListener("onLost", (event) => {
      if (byName.delete(event.name)) emit();
    }),
    module.addListener("onError", (event) => {
      const problem: DiscoveryProblem = {
        code: event.code === "denied" ? "denied" : "failed",
        message: typeof event.message === "string" ? event.message : "Couldn't search the Wi-Fi.",
      };
      for (const watcher of watchers) watcher.onProblem?.(problem);
    }),
  ];
  module.start(BRIDGE_SERVICE_TYPE);
}

function stopNative(module: DiscoveryModule) {
  for (const subscription of subscriptions) subscription.remove();
  subscriptions = [];
  byName.clear();
  module.stop();
}

/**
 * Starts looking (or joins a search already running). `onChange` gets the
 * full list each time it changes. Returns a function that stops; the search
 * itself stops when nobody is watching.
 */
export function browseBridges(
  onChange: (bridges: FoundBridge[]) => void,
  onProblem?: (problem: DiscoveryProblem) => void,
): () => void {
  const module = native;
  if (!module) return () => {};
  const watcher: Watcher = { onChange, onProblem };
  watchers.add(watcher);
  if (watchers.size === 1) startNative(module);
  else if (byName.size > 0) onChange(current());
  return () => {
    if (!watchers.delete(watcher)) return;
    if (watchers.size === 0) stopNative(module);
  };
}
