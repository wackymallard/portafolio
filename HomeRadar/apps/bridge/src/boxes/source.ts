import { EventEmitter } from "node:events";
import type { HaRegistries, HaState, HaStatus } from "@homeradar/core";
import {
  EncryptionKeyInvalidError,
  EncryptionRequiredError,
  EspHomeClient,
  type EspHomeClientOptions,
} from "esphome-client";
import type { HomeSource } from "../home";
import type { BridgeStore, StoredBox } from "../store";
import type { BoxFinder, FoundBox } from "./finder";

/**
 * Standalone mode: the bridge talks to the room boxes itself, over the same
 * encrypted ESPHome API Home Assistant uses, so no Home Assistant is needed.
 *
 * It presents what the boxes say as the states and registries Home Assistant
 * would have had, with the same names ("sensor.kitchen_radar_target_1_xy").
 * So discovery, fusion, box health and plans drawn with Home Assistant all
 * work unchanged, and a house can move from one to the other.
 */

const ESPHOME_PORT = 6053;
/** How long Add waits for a box to answer. */
const ADD_TIMEOUT_MS = 10_000;
const TARGETS = [1, 2, 3].map((n) => `target_${n}_xy`);
const UNAVAILABLE = "unavailable";

export type BoxProblem = "unreachable" | "wrong_key";

/** What a box said about itself when it was added. */
interface BoxIntro {
  deviceName: string;
  name: string;
  mac: string;
  hasRadar: boolean;
}

export interface DirectSourceOptions {
  log?: (message: string) => void;
  finder?: BoxFinder | null;
  /** First wait before trying a box again; doubles up to retryMaxMs. */
  retryMs?: number;
  retryMaxMs?: number;
  /** For tests. */
  createClient?: (options: EspHomeClientOptions) => EspHomeClient;
}

/** "Kitchen Radar" → "kitchen_radar", as Home Assistant names entities. */
export function entitySlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** A box's key: 32 bytes in base64, as ESPHome writes it. */
export function isBoxKey(key: string): boolean {
  return /^[A-Za-z0-9+/]{43}=$/.test(key);
}

export function parseBoxAddress(text: string): { host: string; port: number } | null {
  const match = /^([A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(text.trim());
  if (!match) return null;
  const port = match[2] === undefined ? ESPHOME_PORT : Number(match[2]);
  return port > 0 && port < 65_536 ? { host: match[1]!.toLowerCase(), port } : null;
}

/**
 * An ESPHome state as Home Assistant would write it. The wire format leaves
 * out false, 0 and "", so a missing value means exactly that, unless the box
 * says it has no state yet.
 */
export function stateText(event: { type: string; state?: unknown; missingState?: unknown }): string | null {
  if (event.missingState) return "unknown";
  switch (event.type) {
    case "text_sensor":
      return typeof event.state === "string" ? event.state : "";
    case "sensor": {
      const value = typeof event.state === "number" ? event.state : 0;
      return Number.isFinite(value) ? String(value) : "unknown";
    }
    case "binary_sensor":
    case "switch":
      return event.state ? "on" : "off";
    default:
      return null;
  }
}

/** One room box: keeps a connection open, and tries again when it drops. */
class BoxLink {
  problem: BoxProblem | null = null;
  connected = false;
  private client: EspHomeClient | null = null;
  private retry: NodeJS.Timeout | null = null;
  private wait: number;
  private stopped = false;
  private attempt = 0;

  constructor(
    readonly box: StoredBox,
    private readonly source: DirectSource,
    private readonly options: Required<Pick<DirectSourceOptions, "log" | "retryMs" | "retryMaxMs" | "createClient">> & { finder: BoxFinder | null },
  ) {
    this.wait = options.retryMs;
  }

  async start(): Promise<void> {
    if (this.stopped) return;
    const attempt = ++this.attempt;
    const { box } = this;
    // The router may have given the box a new address since it was added.
    const found = this.options.finder?.boxes().find((b) => b.deviceName === box.deviceName);
    const client = this.options.createClient({
      clientId: "HomeRadar",
      host: found?.address ?? box.host,
      port: found?.port ?? box.port,
      psk: box.key,
      // This class does the trying again, so the first connection and later ones behave the same.
      reconnect: false,
      connectTimeoutMs: 15_000,
      // A box sends something every second: half a minute of silence means it's gone.
      keepAlive: { intervalMs: 10_000, stallTimeoutMs: 25_000 },
    });
    this.client = client;
    const entityIds = new Map<number, string>();
    client.on("entities", (entities) => {
      for (const e of entities) {
        // Home Assistant files text sensors under "sensor." too.
        const domain = e.type === "text_sensor" ? "sensor" : e.type;
        entityIds.set(e.key, `${domain}.${box.id}_${entitySlug(e.name)}`);
      }
    });
    client.on("telemetry", (event) => {
      const entityId = entityIds.get(event.key);
      const text = stateText(event);
      if (this.client === client && entityId && text !== null) this.source.setState(entityId, text);
    });
    client.on("lifecycle", (event) => {
      if (event.kind === "disconnect" && this.connected && this.client === client) this.lost(null);
    });
    try {
      await client.connect();
    } catch (error) {
      if (attempt === this.attempt) this.lost(error);
      return;
    }
    if (this.stopped || attempt !== this.attempt) {
      client.disconnect();
      return;
    }
    this.connected = true;
    this.problem = null;
    this.wait = this.options.retryMs;
    this.options.log(`Room box ${box.name}: connected`);
    this.source.boxChanged();
  }

  turnOff(objectId: string): boolean {
    const id = this.client?.getEntitiesWithIds().find((e) => e.type === "switch" && entitySlug(e.name) === objectId)?.id;
    if (!this.connected || !this.client || !id) return false;
    this.client.command(id as `switch-${string}` & Parameters<EspHomeClient["command"]>[0], { state: false } as never);
    return true;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.connected = false;
    if (this.retry) clearTimeout(this.retry);
    const client = this.client;
    this.client = null;
    await client?.disconnectAsync().catch(() => undefined);
  }

  private lost(error: unknown): void {
    if (this.stopped) return;
    const before = this.problem;
    const was = this.connected;
    this.connected = false;
    this.problem = isKeyError(error) ? "wrong_key" : "unreachable";
    this.client?.disconnect();
    this.client = null;
    this.source.boxOffline(this.box.id);
    // Once per problem, not once per try.
    if (was || before !== this.problem) {
      this.options.log(`Room box ${this.box.name}: ${this.problem === "wrong_key" ? "its key was refused" : "can't reach it"}; trying again in the background`);
    }
    this.retry = setTimeout(() => void this.start(), this.wait);
    this.wait = Math.min(this.wait * 2, this.options.retryMaxMs);
  }
}

function isKeyError(error: unknown): boolean {
  return error instanceof EncryptionKeyInvalidError || error instanceof EncryptionRequiredError;
}

export class DirectSource extends EventEmitter implements HomeSource {
  /** The bridge is its own source, so it's always there; a box that isn't shows as offline by itself. */
  readonly status: HaStatus = "connected";
  readonly statusMessage = undefined;
  readonly haVersion = null;
  readonly states = new Map<string, HaState>();
  registries: HaRegistries = {};
  private readonly links = new Map<string, BoxLink>();
  private readonly options: ConstructorParameters<typeof BoxLink>[2];

  constructor(
    private readonly store: BridgeStore,
    options: DirectSourceOptions = {},
  ) {
    super();
    this.options = {
      log: options.log ?? (() => {}),
      retryMs: options.retryMs ?? 2_000,
      retryMaxMs: options.retryMaxMs ?? 60_000,
      createClient: options.createClient ?? ((o) => new EspHomeClient(o)),
      finder: options.finder ?? null,
    };
    for (const box of store.boxes) this.prepare(box);
    this.updateRegistries();
  }

  start(): void {
    for (const box of this.store.boxes) this.link(box);
  }

  async stop(): Promise<void> {
    await Promise.all([...this.links.values()].map((l) => l.stop()));
    this.links.clear();
  }

  /** Every box says everything it has: there's nothing to choose. */
  async setWatched(): Promise<void> {}

  get boxes(): readonly StoredBox[] {
    return this.store.boxes;
  }

  problem(id: string): BoxProblem | null {
    return this.links.get(id)?.problem ?? null;
  }

  /** Boxes announcing themselves on the network that haven't been added. */
  found(): FoundBox[] {
    const added = new Set(this.store.boxes.map((b) => b.deviceName));
    return (this.options.finder?.boxes() ?? []).filter((b) => !added.has(b.deviceName));
  }

  /** Connects to a box once to check its address and key, then keeps it. Throws with words for the setup page. */
  async addBox(input: { address: string; key: string; room: string }): Promise<StoredBox> {
    const where = parseBoxAddress(input.address);
    if (!where) throw new Error("That isn't a box's address. It looks like kitchen-radar.local or 192.168.1.50.");
    const key = input.key.trim();
    if (!isBoxKey(key)) throw new Error("That isn't a box's key. It's 44 characters ending in =, on the \"key:\" line of the box's file in ESPHome.");
    const room = input.room.trim().slice(0, 40);
    if (!entitySlug(room)) throw new Error("Say which room the box is in.");

    const intro = await this.introduce(where, key);
    if (!intro.hasRadar) throw new Error(`${intro.name} answered, but it has no Target 1 XY sensor: check it runs the HomeRadar room program (guide step 5).`);
    if (this.store.boxes.some((b) => b.deviceName === intro.deviceName || (intro.mac !== "" && b.mac === intro.mac))) {
      throw new Error(`${intro.name} is already added. Remove it first to change its key or room.`);
    }
    const id = entitySlug(intro.name) || entitySlug(intro.deviceName);
    if (!id || this.store.boxes.some((b) => b.id === id)) {
      throw new Error(`Another box is already called ${intro.name}. Give each box its own name in ESPHome.`);
    }
    const box: StoredBox = { id, name: intro.name.slice(0, 64), deviceName: intro.deviceName, mac: intro.mac, ...where, key, room };
    await this.store.addBox(box);
    this.prepare(box);
    this.updateRegistries();
    this.link(box);
    this.boxChanged();
    return box;
  }

  async removeBox(id: string): Promise<void> {
    await this.links.get(id)?.stop();
    this.links.delete(id);
    await this.store.removeBox(id);
    for (const entityId of [...this.states.keys()]) if (this.belongsTo(entityId, id)) this.states.delete(entityId);
    this.updateRegistries();
    this.boxChanged();
  }

  /** The radar chip's own Bluetooth (for its maker's phone app), which isn't needed day to day. */
  turnOffRadarBluetooth(id: string): boolean {
    return this.links.get(id)?.turnOff("radar_bluetooth") ?? false;
  }

  /** @internal Like Home Assistant, a value that's only repeated isn't an update. */
  setState(entityId: string, state: string): void {
    const before = this.states.get(entityId);
    if (before?.state === state) return;
    const now = Date.now();
    this.states.set(entityId, { entity_id: entityId, state, attributes: {}, last_changed: now, last_updated: now });
    this.emit("states", [entityId]);
  }

  /** @internal */
  boxOffline(id: string): void {
    for (const entityId of this.states.keys()) if (this.belongsTo(entityId, id)) this.setState(entityId, UNAVAILABLE);
  }

  /** @internal */
  boxChanged(): void {
    this.emit("discovery");
  }

  /** "kitchen" mustn't claim "kitchen_radar"'s sensors, so the longest matching box id wins. */
  private belongsTo(entityId: string, id: string): boolean {
    const objectId = entityId.slice(entityId.indexOf(".") + 1);
    let owner = "";
    for (const box of this.store.boxes) if (objectId.startsWith(`${box.id}_`) && box.id.length > owner.length) owner = box.id;
    return (owner || id) === id && objectId.startsWith(`${id}_`);
  }

  /** So a box that's off still shows up, as offline. */
  private prepare(box: StoredBox): void {
    for (const target of TARGETS) this.setState(`sensor.${box.id}_${target}`, UNAVAILABLE);
  }

  private updateRegistries(): void {
    const boxes = this.store.boxes;
    const areas = new Map<string, string>();
    for (const box of boxes) if (!areas.has(entitySlug(box.room))) areas.set(entitySlug(box.room), box.room);
    this.registries = {
      areas: [...areas].map(([area_id, name]) => ({ area_id, name })),
      devices: boxes.map((b) => ({ id: b.id, name: b.name, area_id: entitySlug(b.room) })),
      entities: boxes.flatMap((b) => TARGETS.map((t) => ({ entity_id: `sensor.${b.id}_${t}`, platform: "esphome", device_id: b.id }))),
    };
  }

  private link(box: StoredBox): void {
    const link = new BoxLink(box, this, this.options);
    this.links.set(box.id, link);
    void link.start();
  }

  private async introduce(where: { host: string; port: number }, key: string): Promise<BoxIntro> {
    const client = this.options.createClient({ clientId: "HomeRadar setup", ...where, psk: key, reconnect: false, connectTimeoutMs: ADD_TIMEOUT_MS });
    try {
      await client.connect();
      const info = client.deviceInfo();
      const deviceName = info?.name ?? where.host;
      return {
        deviceName,
        name: info?.friendlyName || deviceName,
        mac: (info?.macAddress ?? "").toUpperCase(),
        hasRadar: client.getEntitiesWithIds().some((e) => e.type === "text_sensor" && entitySlug(e.name) === "target_1_xy"),
      };
    } catch (error) {
      if (error instanceof EncryptionRequiredError || error instanceof EncryptionKeyInvalidError) {
        throw new Error("The box refused that key. Copy it again from the \"key:\" line of the box's file in ESPHome.");
      }
      throw new Error(`Couldn't reach a room box at ${where.host}. Check it's powered and on the same Wi-Fi.`);
    } finally {
      await client.disconnectAsync().catch(() => undefined);
    }
  }
}
