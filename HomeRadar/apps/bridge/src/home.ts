import { EventEmitter } from "node:events";
import {
  discoverEntities,
  initialsFor,
  parseHaTime,
  readRadarFrame,
  resolveArea,
  watchedEntityIds,
  type BridgeHome,
  type BridgeLive,
  type Discovery,
  type HaRegistries,
  type HaState,
  type HaStatus,
  type PersonPresence,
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
}

/**
 * Turns the store (who is who) and Home Assistant (states) into the `home`
 * and `live` messages paired phones receive.
 */
export class HomeModel extends EventEmitter<HomeModelEvents> {
  private discoveryCache: Discovery = { phones: [], radars: [], areas: [] };
  private lastHomeJson = "";
  private lastLiveAt = 0;
  private liveTimer: NodeJS.Timeout | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private readonly throttleMs: number;

  constructor(
    private readonly store: BridgeStore,
    readonly source: HomeSource,
    options: HomeModelOptions = {},
  ) {
    super();
    this.throttleMs = options.throttleMs ?? 200;
    source.on("discovery", () => this.refresh());
    source.on("states", () => this.scheduleLive());
    source.on("status", () => this.scheduleLive());
    this.heartbeat = setInterval(() => this.emitLive(), options.heartbeatMs ?? 5_000);
    this.refresh();
  }

  stop(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.liveTimer) clearTimeout(this.liveTimer);
    this.heartbeat = this.liveTimer = null;
  }

  get discovery(): Discovery {
    return this.discoveryCache;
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

  live(now = Date.now()): BridgeLive {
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
    return live;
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
    this.emit("live", this.live(this.lastLiveAt));
  }
}
