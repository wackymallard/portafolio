import { systemScheduler, type Scheduler } from "../connection/base";
import type { Floor } from "../plan/types";
import type { PlanBridgeMessage, PlanPhoneMessage, PlanResult } from "../protocol/index";
import { concatBytes, fromBase64Url, toBase64Url } from "../secure/encoding";
import {
  chunkBytes,
  fromSharedFloors,
  imageHash,
  imageMatchesMime,
  parseSharedFloors,
  planHasContent,
  planImageHashes,
  sameSharedFloors,
  toSharedFloors,
  type ImageMime,
  type SharedFloor,
  type SharedPlan,
} from "./plan";

/**
 * Keeps this phone's floor plan and the bridge's copy the same.
 *
 * The bridge holds the plan everyone sees. Each save goes up with the
 * revision it was edited from; the bridge refuses it if someone else saved in
 * between, and then the person picks which plan to keep. Nothing is merged
 * behind their back and nothing is overwritten without asking.
 */

/** What this phone remembers about the last sync. Stored with the plan. */
export interface PlanSyncRecord {
  /** The bridge this plan was last synced with; null if never. */
  bridgeId: string | null;
  /** The bridge's revision this plan matches or was edited from. */
  revision: number;
  /** Edited on this phone since that revision. */
  dirty: boolean;
}

export const EMPTY_SYNC_RECORD: PlanSyncRecord = { bridgeId: null, revision: 0, dirty: false };

export interface PlanSummary {
  floors: number;
  rooms: number;
  radars: number;
  pictures: number;
}

export type PlanSyncStatus =
  /** Not connected to the bridge. */
  | { kind: "offline" }
  /** Connected; waiting for the bridge's plan. */
  | { kind: "checking" }
  /** Neither this phone nor the bridge has a plan yet. */
  | { kind: "empty" }
  | { kind: "synced"; revision: number; updatedAt: number; updatedBy: string }
  | { kind: "saving"; progress: number }
  | { kind: "downloading"; progress: number }
  /** This phone and the bridge both changed the plan. The person picks one with choose(). */
  | {
      kind: "conflict";
      theirs: PlanSummary & { updatedAt: number; updatedBy: string };
      ours: PlanSummary;
      /** False when this phone has never synced with this bridge (e.g. a second phone with its own plan). */
      editedHere: boolean;
    }
  | { kind: "error"; message: string };

export interface PlanSyncHost {
  /** Sends to the bridge; false when not connected. */
  send(message: PlanPhoneMessage): boolean;
  /** A picture this phone has, by hash. */
  readImage(hash: string): Promise<{ bytes: Uint8Array; mime: ImageMime } | null>;
  /** The local URI of a stored picture, or null if this phone doesn't have it. */
  imageUri(hash: string): Promise<string | null>;
  /** Stores a downloaded picture (already checked against its hash); returns its local URI. */
  writeImage(hash: string, mime: ImageMime, bytes: Uint8Array): Promise<string>;
  /** Replace the plan on this phone with the bridge's (pictures already stored). */
  applyPlan(floors: Floor[]): Promise<void>;
  saveRecord(record: PlanSyncRecord): Promise<void>;
}

export interface PlanSyncOptions {
  bridgeId: string;
  host: PlanSyncHost;
  floors: Floor[];
  record?: PlanSyncRecord | null;
  scheduler?: Scheduler;
  /** How long to wait for the bridge to answer. Default 20 s. */
  timeoutMs?: number;
  /** A wall screen: always takes the bridge's plan and never sends one. */
  readOnly?: boolean;
}

export function summarizePlan(floors: ReadonlyArray<Floor | SharedFloor>): PlanSummary {
  return {
    floors: floors.filter((f) => f.image || f.drawn || f.rooms.length > 0 || f.sensors.length > 0).length,
    rooms: floors.reduce((n, f) => n + f.rooms.length, 0),
    radars: floors.reduce((n, f) => n + f.sensors.length, 0),
    pictures: floors.filter((f) => f.image).length,
  };
}

class Aborted extends Error {}

interface Waiter {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: unknown;
  ms: number;
}

interface Download {
  mime: ImageMime | null;
  total: number;
  parts: Uint8Array[];
}

type Listener = (status: PlanSyncStatus) => void;

export class PlanSync {
  private readonly host: PlanSyncHost;
  private readonly scheduler: Scheduler;
  private readonly timeoutMs: number;
  private local: Floor[];
  private record: PlanSyncRecord;
  private current: PlanSyncStatus = { kind: "offline" };
  private listeners = new Set<Listener>();
  private online = false;
  /** Goes up when the connection drops, so work started before it stops. */
  private generation = 0;
  /** The bridge's plan: undefined until it says, null if it has none. */
  private theirs: SharedPlan | null | undefined = undefined;
  private busy = false;
  /** After an error, wait for something new (an edit, a reconnect, a new plan) before trying again. */
  private failed = false;
  private editVersion = 0;
  private requestCounter = 0;
  private waiters = new Map<string, Waiter>();
  private downloads = new Map<string, Download>();

  constructor(private readonly options: PlanSyncOptions) {
    this.host = options.host;
    this.scheduler = options.scheduler ?? systemScheduler;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.local = options.floors;
    this.record = options.record ?? EMPTY_SYNC_RECORD;
  }

  get status(): PlanSyncStatus {
    return this.current;
  }

  /** The bridge's plan as last heard (undefined while offline or not yet known). */
  get bridgePlan(): SharedPlan | null | undefined {
    return this.theirs;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Call when the bridge connection goes live or drops. */
  setOnline(online: boolean): void {
    if (online === this.online) return;
    this.online = online;
    this.generation += 1;
    this.busy = false;
    this.failed = false;
    this.theirs = undefined;
    this.cancelAll();
    this.setStatus(online ? { kind: "checking" } : { kind: "offline" });
  }

  /** A plan message from the bridge. */
  handle(message: PlanBridgeMessage): void {
    switch (message.type) {
      case "plan":
        this.theirs = message.plan;
        this.failed = false;
        this.evaluate();
        break;
      case "plan_result":
        this.settle(`plan:${message.requestId}`, message);
        break;
      case "image_stored":
        this.settle(`up:${message.hash}`, true);
        break;
      case "image_failed":
        this.reject(`up:${message.hash}`, new Error(`The bridge couldn't store a floor plan picture: ${message.message}`));
        break;
      case "image_data":
        this.receiveChunk(message);
        break;
      case "image_missing":
        this.downloads.delete(message.hash);
        this.reject(`down:${message.hash}`, new Error("The bridge is missing a floor plan picture. Open the plan on the phone that added it."));
        break;
    }
  }

  /** The plan was edited on this phone. */
  localChanged(floors: Floor[]): void {
    this.local = floors;
    this.editVersion += 1;
    if (!this.record.dirty) {
      this.record = { ...this.record, dirty: true };
      void this.host.saveRecord(this.record).catch(() => {});
    }
    this.failed = false;
    this.evaluate();
  }

  /** Settles a conflict: keep the bridge's plan, or replace it with this phone's. */
  choose(keep: "bridge" | "phone"): void {
    if (this.current.kind !== "conflict" || this.busy || this.theirs === undefined) return;
    const theirs = this.theirs;
    if (keep === "bridge") {
      if (theirs) this.run((gen) => this.pull(theirs, gen));
    } else {
      this.run((gen) => this.push(theirs?.revision ?? 0, gen));
    }
  }

  /** Try again after an error. */
  retry(): void {
    this.failed = false;
    this.evaluate();
  }

  // --- deciding what to do ---------------------------------------------------

  private evaluate(): void {
    if (!this.online || this.busy || this.failed || this.theirs === undefined) return;
    const theirs = this.theirs;
    const ours = this.ourFloors();
    if (!ours) return;
    const bridgeId = this.options.bridgeId;
    const syncedBefore = this.record.bridgeId === bridgeId;

    if (!theirs) {
      if (planHasContent(this.local) && !this.options.readOnly) return this.run((gen) => this.push(0, gen));
      return this.setStatus({ kind: "empty" });
    }
    if (sameSharedFloors(ours, theirs.floors)) {
      if (!syncedBefore || this.record.revision !== theirs.revision || this.record.dirty) {
        this.record = { bridgeId, revision: theirs.revision, dirty: false };
        void this.host.saveRecord(this.record).catch(() => {});
      }
      return this.setStatus({ kind: "synced", revision: theirs.revision, updatedAt: theirs.updatedAt, updatedBy: theirs.updatedBy });
    }
    if (this.options.readOnly) return this.run((gen) => this.pull(theirs, gen));
    if (!syncedBefore) {
      if (!planHasContent(this.local)) return this.run((gen) => this.pull(theirs, gen));
      return this.showConflict(theirs, ours, false);
    }
    if (!this.record.dirty) return this.run((gen) => this.pull(theirs, gen));
    if (theirs.revision === this.record.revision) return this.run((gen) => this.push(theirs.revision, gen));
    return this.showConflict(theirs, ours, true);
  }

  /** This phone's plan as it would be shared; null (with an error shown) if it can't be. */
  private ourFloors(): SharedFloor[] | null {
    const shared = toSharedFloors(this.local);
    if (!shared) {
      this.fail("A floor plan picture on this phone isn't ready to share. Open the plan editor and choose the picture again.");
      return null;
    }
    const checked = parseSharedFloors(shared);
    if (!checked) {
      this.fail("The plan has something the bridge can't store (a name that's too long, or too many rooms or radars).");
      return null;
    }
    return checked;
  }

  private showConflict(theirs: SharedPlan, ours: SharedFloor[], editedHere: boolean): void {
    this.setStatus({
      kind: "conflict",
      theirs: { ...summarizePlan(theirs.floors), updatedAt: theirs.updatedAt, updatedBy: theirs.updatedBy },
      ours: summarizePlan(ours),
      editedHere,
    });
  }

  private run(task: (generation: number) => Promise<void>): void {
    this.busy = true;
    const gen = this.generation;
    task(gen)
      .catch((error: unknown) => {
        if (gen !== this.generation || error instanceof Aborted) return;
        this.fail(error instanceof Error ? error.message : "Couldn't sync the plan with the bridge.");
      })
      .finally(() => {
        if (gen !== this.generation) return;
        this.busy = false;
        this.evaluate();
      });
  }

  private check(gen: number): void {
    if (gen !== this.generation) throw new Aborted("offline");
  }

  // --- saving ----------------------------------------------------------------

  private async push(base: number, gen: number): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const floors = this.ourFloors();
      if (!floors) throw new Aborted("not shareable");
      const sentEdit = this.editVersion;
      this.setStatus({ kind: "saving", progress: 0 });
      const requestId = `p${(this.requestCounter += 1)}`;
      const answer = this.wait<PlanResult>(`plan:${requestId}`, this.timeoutMs);
      this.send({ type: "plan_put", requestId, baseRevision: base, floors });
      const result = await answer;
      this.check(gen);
      if (result.ok) {
        this.record = { bridgeId: this.options.bridgeId, revision: result.revision, dirty: this.editVersion !== sentEdit };
        this.theirs = { revision: result.revision, updatedAt: result.updatedAt, updatedBy: result.updatedBy, floors };
        await this.host.saveRecord(this.record);
        return;
      }
      switch (result.code) {
        case "missing_image":
          for (const [i, hash] of result.missing.entries()) {
            await this.upload(hash, gen, i, result.missing.length);
          }
          break;
        case "conflict":
          // Someone else saved first. evaluate() shows the choice; never overwrite their save silently.
          this.theirs = result.plan;
          return;
        case "invalid":
          throw new Error(`The bridge didn't accept the plan: ${result.message}`);
      }
    }
    throw new Error("Couldn't send the floor plan pictures to the bridge. Try again.");
  }

  private async upload(hash: string, gen: number, index: number, count: number): Promise<void> {
    const file = await this.host.readImage(hash);
    this.check(gen);
    if (!file) throw new Error("A floor plan picture is missing on this phone. Open the plan editor and choose it again.");
    if (imageHash(file.bytes) !== hash) {
      throw new Error("A floor plan picture changed on this phone. Open the plan editor and choose it again.");
    }
    const chunks = chunkBytes(file.bytes);
    const stored = this.wait<true>(`up:${hash}`, this.timeoutMs + chunks.length * 500);
    for (const [i, chunk] of chunks.entries()) {
      this.send({
        type: "image_put",
        hash,
        mime: file.mime,
        bytes: file.bytes.length,
        index: i,
        total: chunks.length,
        data: toBase64Url(chunk),
      });
      this.setStatus({ kind: "saving", progress: (index + (i + 1) / chunks.length) / count });
    }
    await stored;
    this.check(gen);
  }

  // --- downloading -----------------------------------------------------------

  private async pull(theirs: SharedPlan, gen: number): Promise<void> {
    const startEdit = this.editVersion;
    this.setStatus({ kind: "downloading", progress: 0 });
    const uris = new Map<string, string>();
    const hashes = planImageHashes(theirs.floors);
    for (const [i, hash] of hashes.entries()) {
      let uri = await this.host.imageUri(hash);
      this.check(gen);
      if (!uri) {
        const file = await this.download(hash, gen);
        uri = await this.host.writeImage(hash, file.mime, file.bytes);
        this.check(gen);
      }
      uris.set(hash, uri);
      this.setStatus({ kind: "downloading", progress: (i + 1) / hashes.length });
    }
    // Edited on this phone while downloading: evaluate() asks which plan to keep.
    if (this.editVersion !== startEdit) return;
    const floors = fromSharedFloors(theirs.floors, (hash) => uris.get(hash)!);
    await this.host.applyPlan(floors);
    this.check(gen);
    this.local = floors;
    this.record = { bridgeId: this.options.bridgeId, revision: theirs.revision, dirty: false };
    await this.host.saveRecord(this.record);
  }

  private async download(hash: string, gen: number): Promise<{ bytes: Uint8Array; mime: ImageMime }> {
    this.downloads.set(hash, { mime: null, total: 0, parts: [] });
    const done = this.wait<{ bytes: Uint8Array; mime: ImageMime }>(`down:${hash}`, this.timeoutMs);
    this.send({ type: "image_get", hash });
    const file = await done;
    this.check(gen);
    return file;
  }

  private receiveChunk(message: Extract<PlanBridgeMessage, { type: "image_data" }>): void {
    const download = this.downloads.get(message.hash);
    if (!download) return;
    const key = `down:${message.hash}`;
    const fail = (text: string) => {
      this.downloads.delete(message.hash);
      this.reject(key, new Error(text));
    };
    if (message.index !== download.parts.length || (download.total !== 0 && message.total !== download.total)) {
      return fail("A floor plan picture arrived out of order. Try again.");
    }
    if (download.mime !== null && message.mime !== download.mime) return fail("A floor plan picture arrived damaged. Try again.");
    download.total = message.total;
    download.mime = message.mime;
    download.parts.push(fromBase64Url(message.data));
    this.touch(key);
    if (download.parts.length < download.total) return;
    this.downloads.delete(message.hash);
    const bytes = concatBytes(...download.parts);
    if (imageHash(bytes) !== message.hash || !imageMatchesMime(bytes, message.mime)) {
      return this.reject(key, new Error("A floor plan picture arrived damaged. Try again."));
    }
    this.settle(key, { bytes, mime: message.mime });
  }

  // --- plumbing --------------------------------------------------------------

  private send(message: PlanPhoneMessage): void {
    if (!this.host.send(message)) throw new Aborted("not connected");
  }

  private wait<T>(key: string, ms: number): Promise<T> {
    this.reject(key, new Aborted("replaced"));
    return new Promise<T>((resolve, reject) => {
      const waiter: Waiter = { resolve: resolve as (value: unknown) => void, reject, timer: null, ms };
      this.waiters.set(key, waiter);
      this.touch(key);
    });
  }

  /** Restarts a waiter's timeout (used while picture pieces keep arriving). */
  private touch(key: string): void {
    const waiter = this.waiters.get(key);
    if (!waiter) return;
    if (waiter.timer !== null) this.scheduler.clearTimeout(waiter.timer);
    waiter.timer = this.scheduler.setTimeout(() => {
      this.downloads.delete(key.slice(key.indexOf(":") + 1));
      this.reject(key, new Error("The bridge didn't answer in time. Try again."));
    }, waiter.ms);
  }

  private settle(key: string, value: unknown): void {
    const waiter = this.waiters.get(key);
    if (!waiter) return;
    this.waiters.delete(key);
    if (waiter.timer !== null) this.scheduler.clearTimeout(waiter.timer);
    waiter.resolve(value);
  }

  private reject(key: string, error: Error): void {
    const waiter = this.waiters.get(key);
    if (!waiter) return;
    this.waiters.delete(key);
    if (waiter.timer !== null) this.scheduler.clearTimeout(waiter.timer);
    waiter.reject(error);
  }

  private cancelAll(): void {
    for (const key of [...this.waiters.keys()]) this.reject(key, new Aborted("offline"));
    this.downloads.clear();
  }

  private fail(message: string): void {
    this.failed = true;
    this.setStatus({ kind: "error", message });
  }

  private setStatus(status: PlanSyncStatus): void {
    this.current = status;
    for (const listener of [...this.listeners]) listener(status);
  }
}
