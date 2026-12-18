import { EventEmitter } from "node:events";
import {
  discoverEntities,
  FusionEngine,
  fromSharedFloors,
  initialsFor,
  phoneRoomsFromLive,
  parseHaTime,
  readRadarFrame,
  resolveArea,
  watchedEntityIds,
  type BridgeHome,
  type BridgeLive,
  type Floor,
  type Discovery,
  type HaRegistries,
  type HaState,
  type HaStatus,
  type PersonPresence,
  type SharedPlan,
} from "@homeradar/core";
import type { BridgeStore } from "./store";

/** What the model needs from Home Assistant; the real client or a stand-in when no token is set. */
export interface HomeSource extends EventEmitter {
  status: HaStatus;
  statusMessage: string | undefined;
  haVersion: string | null;
  states: Map<string, HaState>;
  registries: HaRegistries;
  setWatched(entityIds: string[]): Promise<void>;
}

/** Used when there's no Home Assistant token: everything is empty and says why. */
export class UnconfiguredSource extends EventEmitter implements HomeSource {
  status: HaStatus = "not_configured";
  statusMessage = "No Home Assistant token. Add HA_URL and HA_TOKEN to .env, or run the bridge as a Home Assistant add-on.";
  haVersion = null;
  states = new Map<string, HaState>();
  registries: HaRegistries = {};
  async setWatched(): Promise<void> {}
}

export interface HomeModelEvents {
  home: [home: BridgeHome];
  live: [live: BridgeLive];
}

export interface HomeModelOptions {
  /** At most one live update per this many ms. Default 200. */
  throttleMs?: number;
  /** Send a live update at least this often, even with no changes. Default 5000. */
  heartbeatMs?: number;
  /**
   * The shared floor plan, to fuse phones and radars into dots on it. Without
   * one (or before anyone has drawn a plan) live updates carry no tracks.
   */
  plans?: PlanSource;
}

/** What the model needs from the plan store. */
export interface PlanSource extends EventEmitter<{ change: [plan: SharedPlan | null] }> {
  readonly plan: SharedPlan | null;
}

/**
 * Turns the store (who is who) and Home Assistant (states) into the `home`
 * and `live` messages paired phones receive. With a shared plan, each live
 * update also runs fusion: phones' rooms and radar readings become one dot
 * per person plus unknown people (see FusionEngine in core).
 */
export class HomeModel extends EventEmitter<HomeModelEvents> {
  private discoveryCache: Discovery = { phones: [], radars: [], areas: [] };
  private lastHomeJson = "";
  private lastLiveAt = 0;
  private lastLive: BridgeLive | null = null;
  private liveTimer: NodeJS.Timeout | null = null;
  private wakeTimer: NodeJS.Timeout | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private readonly throttleMs: number;
  private readonly plans: PlanSource | null;
  private fusion = new FusionEngine();
  private fusedRevision: number | null = null;
  private planFloors: Floor[] = [];

  constructor(
    private readonly store: BridgeStore,
    readonly source: HomeSource,
    options: HomeModelOptions = {},
  ) {
    super();
    this.throttleMs = options.throttleMs ?? 200;
    this.plans = options.plans ?? null;
    source.on("discovery", () => this.refresh());
    source.on("states", () => this.scheduleLive());
    source.on("status", () => this.scheduleLive());
    this.plans?.on("change", () => this.scheduleLive());
    this.heartbeat = setInterval(() => this.emitLive(), options.heartbeatMs ?? 5_000);
    this.refresh();
  }

  stop(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.liveTimer) clearTimeout(this.liveTimer);
    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    this.heartbeat = this.liveTimer = this.wakeTimer = null;
  }

  get discovery(): Discovery {
    return this.discoveryCache;
  }

  /** The shared plan's floors as fusion uses them; empty without a plan. */
  get floors(): readonly Floor[] {
    return this.planFloors;
  }

  /** Re-reads discovery and the store. Call after people change. */
  refresh(): void {
    this.discoveryCache = discoverEntities([...this.source.states.values()], this.source.registries);
    const phoneEntities = [
      ...this.discoveryCache.phones.map((p) => p.entityId),
      ...this.store.people.map((p) => p.phoneAreaEntity),
    ];
    void this.source.setWatched(watchedEntityIds(phoneEntities, this.discoveryCache.radars.map((r) => r.id))).catch(() => undefined);
    const home = this.home();
    const json = JSON.stringify(home);
    if (json !== this.lastHomeJson) {
      this.lastHomeJson = json;
      this.emit("home", home);
    }
    this.scheduleLive();
  }

  home(): BridgeHome {
    return {
      people: this.store.people.map((p) => ({
        id: p.id,
        name: p.name,
        initial: initialsFor(p.name),
        color: p.color,
        phoneAreaEntity: p.phoneAreaEntity,
      })),
      areas: this.discoveryCache.areas,
      radars: this.discoveryCache.radars,
    };
  }

  /** The latest live update, as sent to phones (worked out now if none was sent yet). */
  live(): BridgeLive {
    return this.lastLive ?? this.computeLive(Date.now());
  }

  /** Reads Home Assistant and steps fusion: call once per update sent. */
  private computeLive(now: number): BridgeLive {
    const states = this.source.states;
    const people: PersonPresence[] = this.store.people.map((person) => {
      const s = states.get(person.phoneAreaEntity);
      const { areaId, areaName } = resolveArea(s?.state ?? null, s?.attributes, this.discoveryCache.areas);
      return {
        personId: person.id,
        state: s ? s.state : null,
        areaId,
        areaName,
        since: parseHaTime(s?.last_changed),
      };
    });
    const live: BridgeLive = {
      ts: now,
      ha: this.source.status,
      people,
      radars: this.discoveryCache.radars.map((r) => readRadarFrame(r.id, (id) => states.get(id))),
    };
    if (this.source.statusMessage) live.haMessage = this.source.statusMessage;
    this.fuse(live);
    this.lastLive = live;
    return live;
  }

  private fuse(live: BridgeLive): void {
    const plan = this.plans?.plan ?? null;
    if (!plan) {
      if (this.fusedRevision !== null) this.fusion = new FusionEngine();
      this.fusedRevision = null;
      this.planFloors = [];
      return;
    }
    if (plan.revision !== this.fusedRevision) {
      this.planFloors = fromSharedFloors(plan.floors, (hash) => hash);
      this.fusion.setFloors(this.planFloors);
      this.fusedRevision = plan.revision;
    }
    const floors = this.planFloors;
    const phones = phoneRoomsFromLive(floors, this.store.people, live);
    live.tracks = this.fusion.step({ ts: live.ts, phones, radars: live.radars }).tracks;
    // Lost bodies expire and unknown dots hide on their own clock, even when
    // Home Assistant sends nothing new.
    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    this.wakeTimer = null;
    const wake = this.fusion.nextWakeAt();
    if (wake !== null) {
      this.wakeTimer = setTimeout(() => {
        this.wakeTimer = null;
        this.scheduleLive();
      }, Math.max(0, wake - Date.now()));
    }
  }

  private scheduleLive(): void {
    if (this.liveTimer) return;
    const wait = Math.max(0, this.lastLiveAt + this.throttleMs - Date.now());
    this.liveTimer = setTimeout(() => {
      this.liveTimer = null;
      this.emitLive();
    }, wait);
  }

  private emitLive(): void {
    this.lastLiveAt = Date.now();
    this.emit("live", this.computeLive(this.lastLiveAt));
  }
}
