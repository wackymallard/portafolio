import { EventEmitter } from "node:events";
import type { HaRegistries, HaState, HaStatus, SetupBoxStatus } from "@homeradar/core";
import {
  EncryptionKeyInvalidError,
  EncryptionRequiredError,
  EspHomeClient,
  type EspHomeClientOptions,
} from "esphome-client";
import type { HomeSource } from "../home";
import { parsePhoneKey, PhoneMatcher } from "../phones/key";
import { PhoneRoomPicker, type HeardBy, type PhoneRoomLimits } from "../phones/rooms";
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

/** The program a box runs. */
export interface BoxProgram {
  project: string;
  version: string;
}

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
  /** For tests: how phones are placed, and how often. */
  phoneRooms?: PhoneRoomLimits;
  phoneTickMs?: number;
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
  /** The program it runs, once it has said. */
  program: BoxProgram | null = null;
  private client: EspHomeClient | null = null;
  private retry: NodeJS.Timeout | null = null;
  private wait: number;
  private stopped = false;
  private attempt = 0;
  private listening: AbortController | null = null;

  /** Where the box is now: the router may have given it a new address since it was added. */
  get where(): { host: string; port: number } {
    const found = this.options.finder?.boxes().find((b) => b.deviceName === this.box.deviceName);
    return { host: found?.address ?? this.box.host, port: found?.port ?? this.box.port };
  }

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
    const client = this.options.createClient({
      clientId: "HomeRadar",
      ...this.where,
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
      if (this.client === client && entityId && text !== null) this.source.setState(entityId, text, box.id);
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
    const info = client.deviceInfo();
    this.program = info?.projectName && info.projectVersion ? { project: info.projectName.slice(0, 64), version: info.projectVersion.slice(0, 32) } : null;
    this.connected = true;
    this.problem = null;
    this.wait = this.options.retryMs;
    this.options.log(`Room box ${box.name}: connected`);
    this.source.boxChanged();
    this.listen();
  }

  /**
   * Starts or stops passing on the Bluetooth the box hears. A box gives its
   * Bluetooth to one listener, the newest: taking it would stop Bermuda in a
   * Home Assistant using the same box, so only when there are phones to find.
   */
  listen(): void {
    const wanted = this.connected && this.source.wantsBluetooth;
    if (!wanted) {
      this.listening?.abort();
      this.listening = null;
      return;
    }
    const client = this.client;
    if (this.listening || !client?.bluetooth.available) return;
    const listening = (this.listening = new AbortController());
    void (async () => {
      for await (const ad of client.bluetooth.advertisements({ signal: listening.signal, highWaterMark: 1_000 })) {
        this.source.heard(this.box.id, ad.address, ad.rssi);
      }
    })().catch((error: unknown) => {
      if (!listening.signal.aborted) this.options.log(`Room box ${this.box.name}: stopped hearing Bluetooth (${(error as Error).message})`);
    });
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
    this.listen();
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
    this.listen();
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
  /** Which box each sensor belongs to. */
  private readonly owners = new Map<string, string>();
  private readonly matcher = new PhoneMatcher();
  private readonly pickers = new Map<string, PhoneRoomPicker>();
  private readonly phoneRooms: PhoneRoomLimits | undefined;
  private readonly phoneTickMs: number;
  private phoneTimer: NodeJS.Timeout | null = null;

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
    this.phoneRooms = options.phoneRooms;
    this.phoneTickMs = options.phoneTickMs ?? 1_000;
    for (const box of store.boxes) this.prepare(box);
    this.phonesChanged();
    this.updateRegistries();
  }

  start(): void {
    for (const box of this.store.boxes) this.link(box);
  }

  async stop(): Promise<void> {
    if (this.phoneTimer) clearInterval(this.phoneTimer);
    this.phoneTimer = null;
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

  boxStatus(id: string): SetupBoxStatus {
    const link = this.links.get(id);
    return link?.connected ? "connected" : (link?.problem ?? "connecting");
  }

  /** A connected box's program, and where to send it a new one. */
  running(id: string): { program: BoxProgram; host: string } | null {
    const link = this.links.get(id);
    return link?.connected && link.program ? { program: link.program, host: link.where.host } : null;
  }

  /** A kit box announcing itself, by the hardware address on its sticker. */
  findByMac(mac: string): FoundBox | null {
    return this.options.finder?.boxes().find((b) => b.mac === mac) ?? null;
  }

  /** Boxes announcing themselves on the network that haven't been added. */
  found(): FoundBox[] {
    const added = new Set(this.store.boxes.map((b) => b.deviceName));
    return (this.options.finder?.boxes() ?? []).filter((b) => !added.has(b.deviceName));
  }

  /** Connects to a box once to check its address and key, then keeps it. Throws with words for the setup page. */
  async addBox(input: { address: string; key: string; room: string; kit?: boolean }): Promise<StoredBox> {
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
    const box: StoredBox = { id, name: input.kit ? this.kitName(room) : intro.name.slice(0, 64), deviceName: intro.deviceName, mac: intro.mac, ...where, key, room };
    await this.store.addBox(box);
    this.prepare(box);
    this.updateRegistries();
    this.link(box);
    this.boxChanged();
    return box;
  }

  /** Kit boxes all call themselves "Room Box" and some digits: the room says more. */
  private kitName(room: string): string {
    const taken = new Set(this.store.boxes.map((b) => b.name));
    for (let n = 1; ; n++) {
      const name = n === 1 ? `${room} box` : `${room} box ${n}`;
      if (!taken.has(name)) return name;
    }
  }

  async removeBox(id: string): Promise<void> {
    await this.links.get(id)?.stop();
    this.links.delete(id);
    await this.store.removeBox(id);
    for (const [entityId, owner] of [...this.owners]) {
      if (owner !== id) continue;
      this.owners.delete(entityId);
      this.states.delete(entityId);
    }
    this.updateRegistries();
    this.boxChanged();
  }

  /** Gives the bridge someone's phone key, adding them if they're new. Throws with words for the setup page. */
  async addPhone(name: string, keyText: string): Promise<void> {
    const key = parsePhoneKey(keyText);
    if (!key) throw new Error("That isn't a phone key. It's the Remote IRK from your Mac's Keychain (24 characters ending in ==), or 32 letters and digits.");
    await this.store.setPhoneKey(name, key);
    this.phonesChanged();
  }

  /** Call after people change. */
  phonesChanged(): void {
    const phones = this.store.people.filter((p) => p.phoneKey);
    this.matcher.setPhones(phones.map((p) => ({ personId: p.id, key: p.phoneKey! })));
    const ids = new Set(phones.map((p) => p.id));
    for (const id of this.pickers.keys()) if (!ids.has(id)) this.pickers.delete(id);
    for (const id of ids) if (!this.pickers.has(id)) this.pickers.set(id, new PhoneRoomPicker(Date.now(), this.phoneRooms));
    const sensors = new Set(phones.map((p) => p.phoneAreaEntity));
    for (const entityId of [...this.states.keys()]) if (!this.owners.has(entityId) && !sensors.has(entityId)) this.states.delete(entityId);
    if (ids.size > 0) this.phoneTimer ??= setInterval(() => this.placePhones(), this.phoneTickMs);
    else if (this.phoneTimer) {
      clearInterval(this.phoneTimer);
      this.phoneTimer = null;
    }
    this.placePhones();
    for (const link of this.links.values()) link.listen();
  }

  get wantsBluetooth(): boolean {
    return this.pickers.size > 0;
  }

  /** Which boxes hear this person's phone, best first. */
  heardBy(personId: string): (HeardBy & { name: string })[] {
    const names = new Map(this.store.boxes.map((b) => [b.id, b.name]));
    return (this.pickers.get(personId)?.heardBy(Date.now()) ?? []).flatMap((h) => (names.has(h.boxId) ? [{ ...h, name: names.get(h.boxId)! }] : []));
  }

  /** @internal Anyone else's device is dropped here: nothing about it is kept but "not ours", in memory. */
  heard(boxId: string, address: bigint, rssi: number): void {
    const personId = this.matcher.match(address);
    if (personId !== null) this.pickers.get(personId)?.hear(boxId, rssi, Date.now());
  }

  private placePhones(): void {
    const now = Date.now();
    const rooms = new Map(this.store.boxes.map((b) => [b.id, b.room]));
    for (const person of this.store.people) {
      const picker = this.pickers.get(person.id);
      if (picker) this.setState(person.phoneAreaEntity, picker.room(now, (id) => rooms.get(id)));
    }
  }

  /** The radar chip's own Bluetooth (for its maker's phone app), which isn't needed day to day. */
  turnOffRadarBluetooth(id: string): boolean {
    return this.links.get(id)?.turnOff("radar_bluetooth") ?? false;
  }

  /** @internal Like Home Assistant, a value that's only repeated isn't an update. */
  setState(entityId: string, state: string, boxId?: string): void {
    if (boxId !== undefined) this.owners.set(entityId, boxId);
    const before = this.states.get(entityId);
    if (before?.state === state) return;
    const now = Date.now();
    this.states.set(entityId, { entity_id: entityId, state, attributes: {}, last_changed: now, last_updated: now });
    this.emit("states", [entityId]);
  }

  /** @internal */
  boxOffline(id: string): void {
    for (const [entityId, owner] of this.owners) if (owner === id) this.setState(entityId, UNAVAILABLE);
  }

  /** @internal */
  boxChanged(): void {
    this.emit("discovery");
  }

  /** So a box that's off still shows up, as offline. */
  private prepare(box: StoredBox): void {
    for (const target of TARGETS) this.setState(`sensor.${box.id}_${target}`, UNAVAILABLE, box.id);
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
