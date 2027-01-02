import {
  claimBridge,
  createEmptyFloor,
  createHomeConfig,
  DEFAULT_FLOOR_NAMES,
  defaultUnitsForLocale,
  DemoConnection,
  EMPTY_SYNC_RECORD,
  LocalBridgeConnection,
  PairRequestError,
  parsePairingLink,
  parseSubscriptionInfo,
  PlanSync,
  sampleHouse,
  type BridgeCredentials,
  type BridgeState,
  type ConnectionStatus,
  type Floor,
  type HaArea,
  type HomeConfig,
  type HistoryAnswer,
  type HomeConnection,
  type PairingInfo,
  type PlanSyncRecord,
  type PlanSyncStatus,
  type PlanReport,
  type RelayInfo,
  type SetupAction,
  type SetupAnswer,
  type SetupCode,
  type Snapshot,
  type SubscriptionInfo,
  type UnitSystem,
} from "@homeradar/core";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clearCredentials, loadCredentials, saveCredentials } from "@/bridge/credentials";
import { browseBridges, isDiscoveryAvailable } from "@/bridge/discovery";
import { randomBytes } from "@/bridge/random";
import { HOUSEHOLD } from "@/household";
import {
  deleteUnusedImages,
  fingerprintImages,
  imageUriByHash,
  loadPlan,
  readImageByHash,
  savePlan,
  writeImageByHash,
} from "@/storage/planStore";
import type { UnknownDots } from "@/storage/types";

/**
 * "demo": the fictional sample house, simulated.
 * "home": your own floor plans, live from the bridge once this phone is paired
 *         (simulated before that).
 */
export type SessionMode = "demo" | "home";

/** Where the positions on screen come from. */
export type DataSource = "demo" | "simulated" | "bridge";

export type PairResult = { ok: true; bridgeName: string } | { ok: false; error: string };

export interface SessionValue {
  mode: SessionMode | null;
  source: DataSource | null;
  config: HomeConfig | null;
  snapshot: Snapshot | null;
  status: ConnectionStatus;
  /** What the bridge connection knows (null unless showing live data). */
  bridge: BridgeState | null;
  /**
   * Home Assistant's areas: live from the bridge, or the ones it sent last
   * time, so the plan can be edited away from home. Empty if never paired.
   */
  areas: HaArea[];
  /**
   * The bridge's plan (milestone 8): live from the bridge, or what it said
   * last time. Null if never heard (not paired, or a bridge older than 0.8).
   */
  subscription: SubscriptionInfo | null;
  /** The paired bridge reads the room boxes itself: there is no Home Assistant to talk about. */
  direct: boolean;
  paused: boolean;
  /** Floors of your own house, saved on this phone. */
  homeFloors: Floor[];
  planLoaded: boolean;
  hasHomePlan: boolean;
  /** The paired bridge, if any. */
  pairing: BridgeCredentials | null;
  pairingLoaded: boolean;
  /** Draw uploaded plans dark-adapted to the theme, or in their own colours. */
  darkPlan: boolean;
  setDarkPlan(dark: boolean): void;
  /** Feet and inches, or metres. */
  units: UnitSystem;
  setUnits(units: UnitSystem): void;
  /** Show dots no phone accounts for ("Person or pet"), or hide them. */
  unknownDots: UnknownDots;
  setUnknownDots(value: UnknownDots): void;
  /** Sharing the plan with the bridge; null when not connected to one. */
  planSync: PlanSyncStatus | null;
  /** Settles a plan conflict: keep the bridge's plan or this phone's. */
  resolvePlanConflict(keep: "bridge" | "phone"): void;
  retryPlanSync(): void;
  startDemo(): void;
  startHome(): void;
  stop(): void;
  setPaused(paused: boolean): void;
  saveHomeFloor(floor: Floor): Promise<void>;
  /** Saves several floors at once (moving a radar between floors changes two). */
  saveHomeFloors(floors: Floor[]): Promise<void>;
  /**
   * Saves a pairing link from the bridge's setup page (scanned or pasted).
   * Phones refuse links made for wall screens; the dashboard takes either.
   */
  pairBridge(link: string, options?: { screen?: boolean }): Promise<PairResult>;
  /** Saves a pairing the bridge sent after someone tapped Approve on its setup page. */
  savePairing(info: PairingInfo): Promise<PairResult>;
  /** Uses a bridge's setup code, which makes this phone the one that can set it up. */
  claimBridge(code: SetupCode, label: string): Promise<PairResult>;
  forgetBridge(): Promise<void>;
  /** The Set up screen opened or closed: fills in (or empties) bridge.setup. */
  watchSetup(on: boolean): void;
  /** Changes something on the bridge from the Set up screen. */
  setup(action: SetupAction): Promise<SetupAnswer>;
  /**
   * Room visits overlapping [from, to) from the bridge (or the demo). Nothing
   * is kept on the phone: each call asks again.
   */
  history(from: number, to: number): Promise<HistoryAnswer>;
  /**
   * Tells the bridge what the app store has for its account (milestone 8):
   * after a purchase, a restore, or a look-up. False if it couldn't be sent.
   */
  reportSubscription(report: PlanReport): boolean;
  /** Deletes the activity history on the bridge (or in the demo). False if it couldn't be sent. */
  clearHistory(): boolean;
  /** Goes up whenever shown history may be out of date (deleted, or a new connection). */
  historyVersion: number;
}

const SessionContext = createContext<SessionValue | null>(null);

function defaultFloors(): Floor[] {
  return DEFAULT_FLOOR_NAMES.map((f) => createEmptyFloor(f.id, f.name, f.level));
}

/** Keeps the three default floors even if a plan had fewer. */
function withDefaultFloors(floors: Floor[]): Floor[] {
  const byId = new Map(floors.map((f) => [f.id, f]));
  const defaults = defaultFloors();
  const known = new Set(defaults.map((f) => f.id));
  return [...defaults.map((f) => byId.get(f.id) ?? f), ...floors.filter((f) => !known.has(f.id))];
}

/** The page's address in a browser; null in the phone app. */
function pageLocation(): { protocol: string; hostname: string; port: string } | null {
  const location = (globalThis as { location?: { protocol?: unknown; hostname?: unknown; port?: unknown } }).location;
  if (!location || typeof location.protocol !== "string" || typeof location.hostname !== "string") return null;
  return { protocol: location.protocol, hostname: location.hostname, port: typeof location.port === "string" ? location.port : "" };
}

/** Looks for this bridge on the Wi-Fi for a few seconds. Null where the app can't look (Expo Go, the web). */
function findBridgeHost(bridgeId: string): Promise<string | null> {
  if (!isDiscoveryAvailable()) return Promise.resolve(null);
  return new Promise((resolve) => {
    let stop: (() => void) | null = null;
    let settled = false;
    const done = (host: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // The first answer can come before browseBridges returns.
      setTimeout(() => stop?.(), 0);
      resolve(host);
    };
    const timer = setTimeout(() => done(null), 8_000);
    stop = browseBridges(
      (found) => {
        const bridge = found.find((b) => b.bridgeId === bridgeId);
        if (bridge) done(bridge.host);
      },
      () => done(null),
    );
  });
}

function phoneLocale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<SessionMode | null>(null);
  const [source, setSource] = useState<DataSource | null>(null);
  const [config, setConfig] = useState<HomeConfig | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [bridge, setBridge] = useState<BridgeState | null>(null);
  const [savedAreas, setSavedAreas] = useState<HaArea[]>([]);
  const [savedSubscription, setSavedSubscription] = useState<SubscriptionInfo | null>(null);
  const [savedDirect, setSavedDirect] = useState(false);
  const [paused, setPausedState] = useState(false);
  const [homeFloors, setHomeFloors] = useState<Floor[]>(defaultFloors);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [darkPlan, setDarkPlanState] = useState(true);
  const [unitsSetting, setUnitsSetting] = useState<UnitSystem | undefined>(undefined);
  const [unknownDots, setUnknownDotsState] = useState<UnknownDots>("show");
  const [pairing, setPairing] = useState<BridgeCredentials | null>(null);
  const [pairingLoaded, setPairingLoaded] = useState(false);
  const [planSync, setPlanSync] = useState<PlanSyncStatus | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  const connectionRef = useRef<HomeConnection | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const planSyncRef = useRef<PlanSync | null>(null);
  const setupWatchedRef = useRef(false);
  const pausedRef = useRef(false);
  const pendingRef = useRef<Snapshot | null>(null);
  const homeFloorsRef = useRef(homeFloors);
  const pairingRef = useRef(pairing);
  pairingRef.current = pairing;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  /** Everything saved in plan.json, kept here so each save writes all of it. */
  const storedRef = useRef<{ darkPlan: boolean; units?: UnitSystem; unknownDots?: UnknownDots; sync: PlanSyncRecord; areas?: HaArea[]; subscription?: SubscriptionInfo; direct?: boolean }>({
    darkPlan: true,
    sync: EMPTY_SYNC_RECORD,
  });
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());

  const units = useMemo<UnitSystem>(() => unitsSetting ?? defaultUnitsForLocale(phoneLocale()), [unitsSetting]);

  /** Writes plan.json; saves run one after another so an older one never lands last. */
  const persist = useCallback((): Promise<void> => {
    const stored = storedRef.current;
    const plan = {
      version: 1 as const,
      floors: homeFloorsRef.current,
      darkPlan: stored.darkPlan,
      units: stored.units,
      unknownDots: stored.unknownDots,
      sync: stored.sync,
      areas: stored.areas,
      subscription: stored.subscription,
      direct: stored.direct,
    };
    const next = saveChainRef.current.then(() => savePlan(plan));
    saveChainRef.current = next.catch((error: unknown) => console.warn("HomeRadar: couldn't save the plan", error));
    return next;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const plan = await loadPlan();
      if (cancelled || !plan) return;
      let floors = withDefaultFloors(plan.floors);
      storedRef.current = {
        darkPlan: plan.darkPlan ?? true,
        units: plan.units,
        unknownDots: plan.unknownDots,
        sync: plan.sync ?? EMPTY_SYNC_RECORD,
        areas: plan.areas,
        subscription: parseSubscriptionInfo(plan.subscription) ?? undefined,
        direct: plan.direct === true,
      };
      // Pictures from before milestone 3 get their fingerprint, so they can be shared.
      const fingerprinted = await fingerprintImages(floors);
      if (cancelled) return;
      if (fingerprinted) floors = fingerprinted;
      homeFloorsRef.current = floors;
      setHomeFloors(floors);
      setDarkPlanState(storedRef.current.darkPlan);
      setUnitsSetting(plan.units);
      setUnknownDotsState(plan.unknownDots === "hide" ? "hide" : "show");
      setSavedAreas(plan.areas ?? []);
      setSavedSubscription(storedRef.current.subscription ?? null);
      setSavedDirect(storedRef.current.direct === true);
      if (fingerprinted) await persist();
    })()
      .catch((error: unknown) => console.warn("HomeRadar: couldn't load the plan", error))
      .finally(() => !cancelled && setPlanLoaded(true));
    loadCredentials()
      .then((saved) => !cancelled && setPairing(saved))
      .finally(() => !cancelled && setPairingLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [persist]);

  const disconnect = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    planSyncRef.current?.setOnline(false);
    planSyncRef.current = null;
    setPlanSync(null);
    connectionRef.current?.disconnect();
    connectionRef.current = null;
  }, []);

  /** Keeps Home Assistant's area list for when the bridge can't be reached. */
  const rememberAreas = useCallback(
    (areas: HaArea[] | undefined) => {
      if (!areas) return;
      const slim = areas.map((a) => ({ id: a.id, name: a.name }));
      const before = storedRef.current.areas;
      if (before && JSON.stringify(before) === JSON.stringify(slim)) return;
      storedRef.current = { ...storedRef.current, areas: slim };
      setSavedAreas(slim);
      void persist();
    },
    [persist],
  );

  /** Keeps the bridge's plan for when it can't be reached. */
  const rememberSubscription = useCallback(
    (info: SubscriptionInfo | null | undefined) => {
      if (!info) return;
      if (JSON.stringify(storedRef.current.subscription) === JSON.stringify(info)) return;
      storedRef.current = { ...storedRef.current, subscription: info };
      setSavedSubscription(info);
      void persist();
    },
    [persist],
  );

  /** Keeps whether the bridge works without Home Assistant, for the words and buttons shown before it answers. */
  const rememberDirect = useCallback(
    (features: readonly string[] | null) => {
      if (!features) return;
      const direct = features.includes("direct");
      if ((storedRef.current.direct ?? false) === direct) return;
      storedRef.current = { ...storedRef.current, direct };
      setSavedDirect(direct);
      void persist();
    },
    [persist],
  );

  /** Remote access changed on the bridge: keep (or drop) the relay with the pairing. */
  const rememberRelay = useCallback(async (relay: RelayInfo | null) => {
    const current = pairingRef.current;
    if (!current) return;
    const { relay: _old, ...rest } = current;
    const next: BridgeCredentials = relay ? { ...rest, relay } : rest;
    try {
      await saveCredentials(next);
    } catch (error) {
      console.warn("HomeRadar: couldn't save the relay", error);
      return;
    }
    if (pairingRef.current?.deviceId !== current.deviceId) return;
    pairingRef.current = next;
    setPairing(next);
  }, []);

  const attach = useCallback(
    (nextMode: SessionMode, nextSource: DataSource, connection: HomeConnection, sync: PlanSync | null = null) => {
      disconnect();
      connectionRef.current = connection;
      planSyncRef.current = sync;
      const unsubscribeSync = sync?.subscribe((next) => {
        if (planSyncRef.current === sync) setPlanSync(next);
      });
      setPlanSync(sync?.status ?? null);
      const unsubscribeConnection = connection.subscribe((event) => {
        switch (event.type) {
          case "config":
            setConfig(event.config);
            break;
          case "status":
            setStatus(event.status);
            sync?.setOnline(event.status === "live");
            break;
          case "bridge":
            setBridge(event.bridge);
            rememberAreas(event.bridge.home?.areas);
            rememberSubscription(event.bridge.subscription);
            rememberDirect(event.bridge.features);
            break;
          case "plan":
            sync?.handle(event.message);
            break;
          case "snapshot":
            if (pausedRef.current) pendingRef.current = event.snapshot;
            else setSnapshot(event.snapshot);
            break;
          case "history_cleared":
            setHistoryVersion((v) => v + 1);
            break;
          case "relay":
            void rememberRelay(event.relay);
            break;
        }
      });
      unsubscribeRef.current = () => {
        unsubscribeConnection();
        unsubscribeSync?.();
      };
      setMode(nextMode);
      setSource(nextSource);
      setSnapshot(null);
      setBridge(null);
      setHistoryVersion((v) => v + 1);
      pendingRef.current = null;
      if (setupWatchedRef.current && connection instanceof LocalBridgeConnection) connection.watchSetup(true);
      void connection.connect();
    },
    [disconnect, rememberAreas, rememberDirect, rememberRelay, rememberSubscription],
  );

  useEffect(() => disconnect, [disconnect]);

  const startDemo = useCallback(
    () => attach("demo", "demo", new DemoConnection({ config: sampleHouse, seed: 7 })),
    [attach],
  );

  const startHomeWith = useCallback(
    (credentials: BridgeCredentials | null, floors: Floor[]) => {
      if (credentials) {
        const page = pageLocation();
        const connection = new LocalBridgeConnection({
          // A page served by the bridge tries the address it was opened with first.
          credentials: page && page.protocol === "http:" && page.port === String(credentials.port) && !credentials.hosts.includes(page.hostname)
            ? { ...credentials, hosts: [page.hostname, ...credentials.hosts].slice(0, 4) }
            : credentials,
          floors,
          houseName: "My house",
          // React Native and browsers both provide WebSocket.
          socketFactory: (url) => new WebSocket(url),
          random: randomBytes,
          // An https page (the dashboard through the relay) may not open plain ws:// sockets.
          allowLan: page?.protocol !== "https:",
        });
        const sync = new PlanSync({
          bridgeId: connection.bridgeId,
          readOnly: credentials.screen === true,
          floors,
          record: storedRef.current.sync,
          host: {
            send: (message) => connection.send(message),
            readImage: readImageByHash,
            imageUri: imageUriByHash,
            writeImage: writeImageByHash,
            applyPlan: async (shared) => {
              // The bridge's plan replaces this phone's (the person chose it, or hadn't edited here).
              const next = withDefaultFloors(shared);
              homeFloorsRef.current = next;
              setHomeFloors(next);
              await persist();
              connection.setFloors(next);
              void deleteUnusedImages(next);
            },
            saveRecord: async (record) => {
              storedRef.current = { ...storedRef.current, sync: record };
              await persist();
            },
          },
        });
        attach("home", "bridge", connection, sync);
      } else {
        const simulated = createHomeConfig("My house", HOUSEHOLD, floors);
        attach("home", "simulated", new DemoConnection({ config: simulated, seed: 21 }));
      }
    },
    [attach, persist],
  );

  // Starting before the saved plan and pairing have loaded would sync an empty
  // plan with the bridge (and could replace edits not shared yet): wait for both.
  const pendingStartRef = useRef(false);
  const loadedRef = useRef(false);
  loadedRef.current = planLoaded && pairingLoaded;

  const startHome = useCallback(() => {
    if (!loadedRef.current) {
      pendingStartRef.current = true;
      return;
    }
    startHomeWith(pairingRef.current, homeFloorsRef.current);
  }, [startHomeWith]);

  useEffect(() => {
    if (planLoaded && pairingLoaded && pendingStartRef.current) {
      pendingStartRef.current = false;
      startHomeWith(pairingRef.current, homeFloorsRef.current);
    }
  }, [planLoaded, pairingLoaded, startHomeWith]);

  const stop = useCallback(() => {
    pendingStartRef.current = false;
    disconnect();
    setMode(null);
    setSource(null);
    setConfig(null);
    setSnapshot(null);
    setBridge(null);
    setStatus("idle");
  }, [disconnect]);

  const setPaused = useCallback((next: boolean) => {
    pausedRef.current = next;
    setPausedState(next);
    if (!next && pendingRef.current) {
      setSnapshot(pendingRef.current);
      pendingRef.current = null;
    }
  }, []);

  const saveHomeFloors = useCallback(
    async (changed: Floor[]) => {
      const byId = new Map(changed.map((f) => [f.id, f]));
      const floors = homeFloorsRef.current.map((f) => byId.get(f.id) ?? f);
      homeFloorsRef.current = floors;
      setHomeFloors(floors);
      // Remember the edit even with no bridge around, so a later sync asks
      // before replacing it. Tell PlanSync straight away (before saving) so a
      // download that finishes meanwhile can't overwrite the edit.
      if (!storedRef.current.sync.dirty) {
        storedRef.current = { ...storedRef.current, sync: { ...storedRef.current.sync, dirty: true } };
      }
      planSyncRef.current?.localChanged(floors);
      await persist();
      if (modeRef.current !== "home") return;
      const connection = connectionRef.current;
      if (connection instanceof LocalBridgeConnection) {
        // Live: redraw on the new plan without reconnecting.
        connection.setFloors(floors);
      } else {
        // Simulated: restart so it walks through the new rooms.
        startHomeWith(null, floors);
      }
    },
    [persist, startHomeWith],
  );

  const saveHomeFloor = useCallback((floor: Floor) => saveHomeFloors([floor]), [saveHomeFloors]);

  const setDarkPlan = useCallback(
    (dark: boolean) => {
      storedRef.current = { ...storedRef.current, darkPlan: dark };
      setDarkPlanState(dark);
      void persist();
    },
    [persist],
  );

  const setUnits = useCallback(
    (next: UnitSystem) => {
      storedRef.current = { ...storedRef.current, units: next };
      setUnitsSetting(next);
      void persist();
    },
    [persist],
  );

  const setUnknownDots = useCallback(
    (next: UnknownDots) => {
      storedRef.current = { ...storedRef.current, unknownDots: next };
      setUnknownDotsState(next);
      void persist();
    },
    [persist],
  );

  const resolvePlanConflict = useCallback((keep: "bridge" | "phone") => planSyncRef.current?.choose(keep), []);
  const retryPlanSync = useCallback(() => planSyncRef.current?.retry(), []);

  /** Saves a new pairing (from a link, a QR code or an approval) and connects with it. */
  const keepPairing = useCallback(
    async (credentials: BridgeCredentials): Promise<PairResult> => {
      try {
        await saveCredentials(credentials);
      } catch (error) {
        console.warn("HomeRadar: couldn't save the pairing", error);
        return { ok: false, error: "This phone couldn't save the pairing. Try again." };
      }
      if (pairingRef.current?.bridgeId !== credentials.bridgeId && storedRef.current.subscription) {
        // Another bridge: the plan we remembered was that one's.
        storedRef.current = { ...storedRef.current, subscription: undefined };
        setSavedSubscription(null);
        void persist();
      }
      setPairing(credentials);
      pairingRef.current = credentials;
      if (modeRef.current === "home") startHomeWith(credentials, homeFloorsRef.current);
      return { ok: true, bridgeName: credentials.bridgeName };
    },
    [persist, startHomeWith],
  );

  const pairBridge = useCallback(
    async (link: string, options: { screen?: boolean } = {}): Promise<PairResult> => {
      const credentials = parsePairingLink(link.trim());
      if (!credentials) {
        return {
          ok: false,
          error: "That isn't a HomeRadar pairing code. On the bridge's setup page, choose “Pair with a QR code”.",
        };
      }
      if (credentials.screen && !options.screen) {
        return {
          ok: false,
          error: "That code is for a wall screen. Pair this phone with Ask to pair, or “Pair with a QR code” on the setup page.",
        };
      }
      if (options.screen && !credentials.screen) {
        // A phone's code would let the screen change the plan: screens get their own.
        return {
          ok: false,
          error: "That code is for a phone. On the bridge's setup page, choose “Pair a screen” instead.",
        };
      }
      return keepPairing(credentials);
    },
    [keepPairing],
  );

  const savePairing = useCallback(
    async (info: PairingInfo): Promise<PairResult> => {
      if (info.screen) {
        return { ok: false, error: "The bridge sent a wall screen's pairing. Try again from this phone." };
      }
      return keepPairing(info);
    },
    [keepPairing],
  );

  const claim = useCallback(
    async (code: SetupCode, label: string): Promise<PairResult> => {
      const request = (hosts: string[]) => claimBridge({ ...code, hosts }, { label, random: randomBytes, socketFactory: (url) => new WebSocket(url) }).result;
      try {
        let info: PairingInfo;
        try {
          info = await request(code.hosts);
        } catch (error) {
          if (!(error instanceof PairRequestError) || error.code !== "unreachable") throw error;
          // A sticker only knows the bridge's name, which some Wi-Fi routers don't pass on: look for it.
          const host = await findBridgeHost(code.bridgeId);
          if (!host) throw error;
          info = await request([host]);
        }
        return await keepPairing(info);
      } catch (error) {
        return { ok: false, error: error instanceof PairRequestError ? error.message : "Setting up didn't work. Try again." };
      }
    },
    [keepPairing],
  );

  const watchSetup = useCallback((on: boolean) => {
    setupWatchedRef.current = on;
    const connection = connectionRef.current;
    if (connection instanceof LocalBridgeConnection) connection.watchSetup(on);
  }, []);

  const setup = useCallback(async (action: SetupAction): Promise<SetupAnswer> => {
    const connection = connectionRef.current;
    if (!(connection instanceof LocalBridgeConnection)) return { ok: false, message: "Not connected to the bridge right now." };
    return connection.setup(action);
  }, []);

  const forgetBridge = useCallback(async () => {
    await clearCredentials();
    setPairing(null);
    pairingRef.current = null;
    // The area list came from that bridge's Home Assistant: don't keep it.
    storedRef.current = { ...storedRef.current, areas: undefined, subscription: undefined, direct: undefined };
    setSavedDirect(false);
    setSavedAreas([]);
    // So is its plan.
    setSavedSubscription(null);
    void persist();
    if (modeRef.current === "home") startHomeWith(null, homeFloorsRef.current);
  }, [persist, startHomeWith]);

  // When the bridge doesn't answer at its saved addresses (or this phone is
  // going through the relay), look for it on the Wi-Fi: the router may have
  // given it a new address. Only in the store build; Expo Go and the web
  // can't use Bonjour.
  const lookForBridge =
    mode === "home" &&
    source === "bridge" &&
    pairing !== null &&
    (bridge?.errorCode === "unreachable" || bridge?.route === "relay");
  useEffect(() => {
    if (!lookForBridge || !isDiscoveryAvailable()) return;
    return browseBridges((found) => {
      const current = pairingRef.current;
      const connection = connectionRef.current;
      if (!current || !(connection instanceof LocalBridgeConnection)) return;
      for (const candidate of found) {
        if (candidate.bridgeId !== current.bridgeId) continue;
        const updated = connection.foundAt(candidate.host);
        if (!updated) continue;
        void saveCredentials(updated).then(
          () => {
            if (pairingRef.current?.deviceId !== updated.deviceId) return;
            pairingRef.current = updated;
            setPairing(updated);
          },
          (error) => console.warn("HomeRadar: couldn't save the bridge's new address", error),
        );
      }
    });
  }, [lookForBridge]);

  const history = useCallback(async (from: number, to: number): Promise<HistoryAnswer> => {
    const connection = connectionRef.current;
    if (!connection) return { ok: false, reason: "offline" };
    if (!connection.history) return { ok: false, reason: "unsupported" };
    return connection.history(from, to);
  }, []);

  const clearHistory = useCallback(() => connectionRef.current?.clearHistory?.() ?? false, []);

  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;
  const reportSubscription = useCallback((report: PlanReport) => {
    const accountId = bridgeRef.current?.subscription?.accountId;
    if (!accountId) return false;
    return connectionRef.current?.reportSubscription?.({ accountId, ...report }) ?? false;
  }, []);

  const hasHomePlan = homeFloors.some((f) => Boolean(f.image) || f.drawn === true || f.rooms.length > 0);

  const areas = bridge?.home?.areas ?? savedAreas;
  const subscription = (source === "bridge" ? bridge?.subscription : null) ?? (pairing ? savedSubscription : null);

  const direct = (source === "bridge" ? bridge?.features?.includes("direct") : undefined) ?? (pairing !== null && savedDirect);

  const value = useMemo<SessionValue>(
    () => ({
      mode,
      source,
      config,
      snapshot,
      status,
      bridge,
      areas,
      subscription,
      direct,
      paused,
      homeFloors,
      planLoaded,
      hasHomePlan,
      pairing,
      pairingLoaded,
      darkPlan,
      setDarkPlan,
      units,
      setUnits,
      unknownDots,
      setUnknownDots,
      planSync,
      resolvePlanConflict,
      retryPlanSync,
      startDemo,
      startHome,
      stop,
      setPaused,
      saveHomeFloor,
      saveHomeFloors,
      pairBridge,
      savePairing,
      claimBridge: claim,
      forgetBridge,
      watchSetup,
      setup,
      history,
      clearHistory,
      historyVersion,
      reportSubscription,
    }),
    [
      mode,
      source,
      config,
      snapshot,
      status,
      bridge,
      areas,
      subscription,
      direct,
      paused,
      homeFloors,
      planLoaded,
      hasHomePlan,
      pairing,
      pairingLoaded,
      darkPlan,
      setDarkPlan,
      units,
      setUnits,
      unknownDots,
      setUnknownDots,
      planSync,
      resolvePlanConflict,
      retryPlanSync,
      startDemo,
      startHome,
      stop,
      setPaused,
      saveHomeFloor,
      saveHomeFloors,
      pairBridge,
      savePairing,
      claim,
      forgetBridge,
      watchSetup,
      setup,
      history,
      clearHistory,
      historyVersion,
      reportSubscription,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside <SessionProvider>");
  return value;
}
