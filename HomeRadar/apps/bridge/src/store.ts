import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  accountIdFor,
  generateDeviceKey,
  isSetupSecret,
  isValidId,
  newSetupSecret,
  parsePlanRecord,
  personPalette,
  randomId,
  slugify,
  uniqueId,
  type DeviceRole,
  type PlanRecord,
} from "@homeradar/core";

/**
 * Everything the bridge remembers, in one JSON file in its data folder
 * (/data inside Home Assistant). It holds each paired phone's key, so it is
 * written with owner-only permissions.
 */

export interface StoredPerson {
  id: string;
  name: string;
  color: string;
  phoneAreaEntity: string;
  /**
   * The phone's Bluetooth key (IRK) as hex, when the bridge finds the phone
   * itself (standalone mode). Secret: whoever has it can follow the phone.
   * Never sent to phones, shown or logged.
   */
  phoneKey?: string;
}

export interface StoredDevice {
  id: string;
  /** Pairing key, base64url. Secret. */
  key: string;
  label: string;
  createdAt: number;
  /** When the phone first connected; null while the QR code is waiting to be scanned. */
  pairedAt: number | null;
  lastSeenAt: number | null;
  /** "screen": a wall screen (dashboard) that can only look. Missing means a phone. */
  role?: DeviceRole;
  /** May set up a standalone bridge: add room boxes, people and other phones. */
  owner?: true;
}

/** A room box the bridge talks to itself (standalone mode, without Home Assistant). */
export interface StoredBox {
  /** What its sensors are named after, e.g. "kitchen_radar" (sensor.kitchen_radar_target_1_xy). */
  id: string;
  name: string;
  /** ESPHome's device name, e.g. "kitchen-radar": how it announces itself. */
  deviceName: string;
  mac: string;
  host: string;
  port: number;
  /** The box's ESPHome encryption key. Secret: never shown or logged. */
  key: string;
  room: string;
}

/** Remote access through the relay (milestone 6). Off unless turned on in the setup page. */
export interface StoredRemote {
  /** Your relay, e.g. https://homeradar-relay.you.workers.dev */
  url: string;
  /** Random; names this bridge's room on the relay. Phones get it with their pairing. */
  relayId: string;
  /** Proves to the relay that this bridge owns the room: the account secret. Never sent to phones. */
  token: string;
  enabled: boolean;
}

interface StoreData {
  version: 1;
  bridgeId: string;
  people: StoredPerson[];
  devices: StoredDevice[];
  remote?: StoredRemote;
  boxes?: StoredBox[];
  /**
   * In the setup code of a standalone bridge (its sticker). Whoever has it can
   * become an owner, once: it's deleted when that phone first connects.
   */
  setupSecret?: string;
  /**
   * Random and secret (milestone 8): the bridge's account ID is worked out
   * from it, and it is the token the bridge gives the relay. Never sent to phones.
   */
  accountSecret?: string;
  /** The household's paid plan, as a phone or the relay last described it. */
  plan?: PlanRecord | null;
}

/** An unscanned pairing code stops working after this long. */
export const PAIRING_TTL_MS = 15 * 60_000;
export const STORE_FILE = "bridge.json";

const nodeRandom = (n: number) => new Uint8Array(randomBytes(n));

export class BridgeStore {
  private constructor(
    private readonly file: string,
    private data: StoreData,
  ) {}

  static async open(dataDir: string): Promise<BridgeStore> {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const file = join(dataDir, STORE_FILE);
    let data: StoreData | null = null;
    try {
      const parsed = JSON.parse(await readFile(file, "utf8")) as Partial<StoreData>;
      if (parsed.version === 1 && isValidId(parsed.bridgeId) && Array.isArray(parsed.people) && Array.isArray(parsed.devices)) {
        data = parsed as StoreData;
      }
    } catch {
      data = null;
    }
    const store = new BridgeStore(file, data ?? { version: 1, bridgeId: randomId(nodeRandom), people: [], devices: [] });
    let changed = !data;
    // Milestone 8: a bridge that already uses a relay keeps its token as the account secret,
    // so the relay works out the same account from what it is already sent.
    const secret = store.data.remote?.token ?? store.data.accountSecret ?? randomId(nodeRandom, 32);
    if (store.data.accountSecret !== secret) {
      store.data.accountSecret = secret;
      changed = true;
    }
    const plan = store.data.plan === undefined || store.data.plan === null ? null : parsePlanRecord(store.data.plan);
    if (plan === null && store.data.plan) changed = true;
    store.data.plan = plan;
    if (changed) await store.save();
    return store;
  }

  /** The "App User ID" this bridge's plan is filed under at RevenueCat. Phones learn it in hello. */
  get accountId(): string {
    return accountIdFor(this.data.accountSecret!);
  }

  get plan(): PlanRecord | null {
    return this.data.plan ?? null;
  }

  async setPlan(plan: PlanRecord | null): Promise<void> {
    this.data.plan = plan;
    await this.save();
  }

  get bridgeId(): string {
    return this.data.bridgeId;
  }

  get people(): readonly StoredPerson[] {
    return this.data.people;
  }

  get boxes(): readonly StoredBox[] {
    return this.data.boxes ?? [];
  }

  async addBox(box: StoredBox): Promise<void> {
    this.data.boxes = [...this.boxes, box];
    await this.save();
  }

  async removeBox(id: string): Promise<void> {
    this.data.boxes = this.boxes.filter((b) => b.id !== id);
    await this.save();
  }

  /** What the setup code proves; null once a phone has used it. */
  get setupSecret(): string | null {
    return this.data.setupSecret ?? null;
  }

  /** Makes a setup code if nobody can set this bridge up yet, or (`another`) whatever the case. */
  async ensureSetupSecret(another = false): Promise<void> {
    if (!another && (isSetupSecret(this.data.setupSecret) || this.data.devices.some((d) => d.owner && d.pairedAt !== null))) return;
    this.data.setupSecret = newSetupSecret(nodeRandom);
    await this.save();
  }

  async setOwner(id: string, owner: boolean): Promise<void> {
    const device = this.data.devices.find((d) => d.id === id);
    if (!device || device.role === "screen") throw new Error("That phone isn't paired any more.");
    if (owner) device.owner = true;
    else delete device.owner;
    await this.save();
  }

  /** Paired phones and codes still waiting to be scanned (expired codes left out). */
  devices(now = Date.now()): StoredDevice[] {
    return this.data.devices.filter((d) => d.pairedAt !== null || now - d.createdAt < PAIRING_TTL_MS);
  }

  findDevice(id: string, now = Date.now()): StoredDevice | undefined {
    return this.devices(now).find((d) => d.id === id);
  }

  async addPerson(name: string, phoneAreaEntity: string): Promise<StoredPerson> {
    const trimmed = name.trim().slice(0, 40);
    if (!trimmed) throw new Error("Give the person a name.");
    if (!/^sensor\.[a-z0-9_]+$/.test(phoneAreaEntity)) throw new Error("That isn't a sensor entity id.");
    if (this.data.people.some((p) => p.phoneAreaEntity === phoneAreaEntity)) {
      throw new Error("That phone is already linked to someone.");
    }
    const used = new Set(this.data.people.map((p) => p.color));
    const color = personPalette.find((c) => !used.has(c)) ?? personPalette[this.data.people.length % personPalette.length]!;
    const person: StoredPerson = {
      id: uniqueId(slugify(trimmed) || "person", this.data.people.map((p) => p.id)),
      name: trimmed,
      color,
      phoneAreaEntity,
    };
    this.data.people.push(person);
    await this.save();
    return person;
  }

  /** Gives someone's phone key to the bridge, adding the person if they're new (standalone mode). */
  async setPhoneKey(name: string, phoneKey: string): Promise<StoredPerson> {
    const key = name.trim().slice(0, 40).toLowerCase();
    const existing = this.data.people.find((p) => p.name.toLowerCase() === key);
    if (this.data.people.some((p) => p !== existing && p.phoneKey === phoneKey)) throw new Error("That phone key already belongs to someone else.");
    let person = existing;
    if (!person) {
      const base = slugify(name.trim()).replace(/-/g, "_");
      const entity = uniqueId(base, this.data.people.map((p) => p.phoneAreaEntity.replace(/^sensor\.|_phone_area$/g, ""))).replace(/-/g, "_");
      person = await this.addPerson(name, `sensor.${entity}_phone_area`);
    }
    person.phoneKey = phoneKey;
    await this.save();
    return person;
  }

  async removePerson(id: string): Promise<void> {
    this.data.people = this.data.people.filter((p) => p.id !== id);
    await this.save();
  }

  /**
   * A new device key: one per phone or wall screen. `name` is what the phone
   * called itself when it asked to pair ("iPhone"); a number is added if taken.
   */
  async createDevice(now = Date.now(), role: DeviceRole = "phone", name = "", owner = false): Promise<StoredDevice> {
    // One setup code makes one owner: an earlier phone that never connected gives way.
    this.data.devices = this.devices(now).filter((d) => !(owner && d.owner && d.pairedAt === null));
    const sameRole = this.data.devices.filter((d) => d.pairedAt !== null && (d.role ?? "phone") === role).length;
    const labels = new Set(this.data.devices.map((d) => d.label));
    let label = `${role === "screen" ? "Screen" : "Phone"} ${sameRole + 1}`;
    if (name.trim()) {
      label = name.trim().slice(0, 40);
      for (let n = 2; labels.has(label); n += 1) label = `${name.trim().slice(0, 36)} ${n}`;
    }
    const device: StoredDevice = {
      id: randomId(nodeRandom),
      key: generateDeviceKey(nodeRandom),
      label,
      createdAt: now,
      pairedAt: null,
      lastSeenAt: null,
      ...(role === "screen" ? { role } : {}),
      ...(owner ? { owner: true as const } : {}),
    };
    this.data.devices.push(device);
    await this.save();
    return device;
  }

  async markSeen(id: string, now = Date.now()): Promise<void> {
    const device = this.data.devices.find((d) => d.id === id);
    if (!device) return;
    const first = device.pairedAt === null;
    device.pairedAt ??= now;
    // The setup code has done its job.
    if (first && device.owner) delete this.data.setupSecret;
    device.lastSeenAt = now;
    // Saving on every connection would wear an SD card for nothing; first pairing matters.
    if (first) await this.save();
  }

  async removeDevice(id: string): Promise<void> {
    this.data.devices = this.data.devices.filter((d) => d.id !== id);
    await this.save();
  }

  get remote(): StoredRemote | null {
    return this.data.remote ?? null;
  }

  /** Turns remote access on with this relay (an address already checked with normalizeRelayUrl). */
  async enableRemote(url: string): Promise<StoredRemote> {
    const before = this.data.remote;
    this.data.remote = {
      url,
      // The same room and token as before, so paired phones keep working.
      relayId: before?.relayId ?? randomId(nodeRandom, 16),
      token: this.data.accountSecret!,
      enabled: true,
    };
    await this.save();
    return this.data.remote;
  }

  async disableRemote(): Promise<void> {
    if (!this.data.remote?.enabled) return;
    this.data.remote = { ...this.data.remote, enabled: false };
    await this.save();
  }

  /** Atomic: write a temporary file, then rename it over the old one. */
  async save(): Promise<void> {
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    await chmod(tmp, 0o600);
    await rename(tmp, this.file);
  }
}
