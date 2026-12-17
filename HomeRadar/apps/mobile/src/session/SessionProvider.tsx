import {
  createEmptyFloor,
  createHomeConfig,
  DEFAULT_FLOOR_NAMES,
  DemoConnection,
  LocalBridgeConnection,
  parsePairingLink,
  sampleHouse,
  type BridgeCredentials,
  type BridgeState,
  type ConnectionStatus,
  type Floor,
  type HomeConfig,
  type HomeConnection,
  type Snapshot,
} from "@homeradar/core";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clearCredentials, loadCredentials, saveCredentials } from "@/bridge/credentials";
import { randomBytes } from "@/bridge/random";
import { HOUSEHOLD } from "@/household";
import { loadPlan, savePlan } from "@/storage/planStore";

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
  startDemo(): void;
  startHome(): void;
  stop(): void;
  setPaused(paused: boolean): void;
  saveHomeFloor(floor: Floor): Promise<void>;
  /** Saves a pairing link from the bridge's setup page (scanned or pasted). */
  pairBridge(link: string): Promise<PairResult>;
  forgetBridge(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

function defaultFloors(): Floor[] {
  return DEFAULT_FLOOR_NAMES.map((f) => createEmptyFloor(f.id, f.name, f.level));
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<SessionMode | null>(null);
  const [source, setSource] = useState<DataSource | null>(null);
  const [config, setConfig] = useState<HomeConfig | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [bridge, setBridge] = useState<BridgeState | null>(null);
  const [paused, setPausedState] = useState(false);
  const [homeFloors, setHomeFloors] = useState<Floor[]>(defaultFloors);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [darkPlan, setDarkPlanState] = useState(true);
  const [pairing, setPairing] = useState<BridgeCredentials | null>(null);
  const [pairingLoaded, setPairingLoaded] = useState(false);
  const darkPlanRef = useRef(true);

  const connectionRef = useRef<HomeConnection | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const pausedRef = useRef(false);
  const pendingRef = useRef<Snapshot | null>(null);
  const homeFloorsRef = useRef(homeFloors);
  homeFloorsRef.current = homeFloors;
  const pairingRef = useRef(pairing);
  pairingRef.current = pairing;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  useEffect(() => {
    let cancelled = false;
    loadPlan()
      .then((plan) => {
        if (cancelled || !plan) return;
        // Keep the three default floors even if an older save had fewer.
        const byId = new Map(plan.floors.map((f) => [f.id, f]));
        setHomeFloors(defaultFloors().map((f) => byId.get(f.id) ?? f));
        darkPlanRef.current = plan.darkPlan ?? true;
        setDarkPlanState(darkPlanRef.current);
      })
      .finally(() => !cancelled && setPlanLoaded(true));
    loadCredentials()
      .then((saved) => !cancelled && setPairing(saved))
      .finally(() => !cancelled && setPairingLoaded(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const disconnect = useCallback(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    connectionRef.current?.disconnect();
    connectionRef.current = null;
  }, []);

  const attach = useCallback(
    (nextMode: SessionMode, nextSource: DataSource, connection: HomeConnection) => {
      disconnect();
      connectionRef.current = connection;
      unsubscribeRef.current = connection.subscribe((event) => {
        switch (event.type) {
          case "config":
            setConfig(event.config);
            break;
          case "status":
            setStatus(event.status);
            break;
          case "bridge":
            setBridge(event.bridge);
            break;
          case "snapshot":
            if (pausedRef.current) pendingRef.current = event.snapshot;
            else setSnapshot(event.snapshot);
            break;
        }
      });
      setMode(nextMode);
      setSource(nextSource);
      setSnapshot(null);
      setBridge(null);
      pendingRef.current = null;
      void connection.connect();
    },
    [disconnect],
  );

  useEffect(() => disconnect, [disconnect]);

  const startDemo = useCallback(
    () => attach("demo", "demo", new DemoConnection({ config: sampleHouse, seed: 7 })),
    [attach],
  );

  const startHomeWith = useCallback(
    (credentials: BridgeCredentials | null, floors: Floor[]) => {
      if (credentials) {
        const connection = new LocalBridgeConnection({
          credentials,
          floors,
          houseName: "My house",
          // React Native and browsers both provide WebSocket.
          socketFactory: (url) => new WebSocket(url),
          random: randomBytes,
        });
        attach("home", "bridge", connection);
      } else {
        const simulated = createHomeConfig("My house", HOUSEHOLD, floors);
        attach("home", "simulated", new DemoConnection({ config: simulated, seed: 21 }));
      }
    },
    [attach],
  );

  const startHome = useCallback(
    () => startHomeWith(pairingRef.current, homeFloorsRef.current),
    [startHomeWith],
  );

  const stop = useCallback(() => {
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

  const saveHomeFloor = useCallback(
    async (floor: Floor) => {
      const floors = homeFloorsRef.current.map((f) => (f.id === floor.id ? floor : f));
      homeFloorsRef.current = floors;
      setHomeFloors(floors);
      await savePlan({ version: 1, floors, darkPlan: darkPlanRef.current });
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
    [startHomeWith],
  );

  const setDarkPlan = useCallback((dark: boolean) => {
    darkPlanRef.current = dark;
    setDarkPlanState(dark);
    void savePlan({ version: 1, floors: homeFloorsRef.current, darkPlan: dark });
  }, []);

  const pairBridge = useCallback(
    async (link: string): Promise<PairResult> => {
      const credentials = parsePairingLink(link.trim());
      if (!credentials) {
        return {
          ok: false,
          error: "That isn't a HomeRadar pairing code. Open the bridge's setup page and choose “Pair a phone”.",
        };
      }
      try {
        await saveCredentials(credentials);
      } catch (error) {
        console.warn("HomeRadar: couldn't save the pairing", error);
        return { ok: false, error: "This phone couldn't save the pairing. Try again." };
      }
      setPairing(credentials);
      pairingRef.current = credentials;
      if (modeRef.current === "home") startHomeWith(credentials, homeFloorsRef.current);
      return { ok: true, bridgeName: credentials.bridgeName };
    },
    [startHomeWith],
  );

  const forgetBridge = useCallback(async () => {
    await clearCredentials();
    setPairing(null);
    pairingRef.current = null;
    if (modeRef.current === "home") startHomeWith(null, homeFloorsRef.current);
  }, [startHomeWith]);

  const value = useMemo<SessionValue>(
    () => ({
      mode,
      source,
      config,
      snapshot,
      status,
      bridge,
      paused,
      homeFloors,
      planLoaded,
      hasHomePlan: homeFloors.some((f) => Boolean(f.image) || f.rooms.length > 0),
      pairing,
      pairingLoaded,
      darkPlan,
      setDarkPlan,
      startDemo,
      startHome,
      stop,
      setPaused,
      saveHomeFloor,
      pairBridge,
      forgetBridge,
    }),
    [
      mode,
      source,
      config,
      snapshot,
      status,
      bridge,
      paused,
      homeFloors,
      planLoaded,
      pairing,
      pairingLoaded,
      darkPlan,
      setDarkPlan,
      startDemo,
      startHome,
      stop,
      setPaused,
      saveHomeFloor,
      pairBridge,
      forgetBridge,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside <SessionProvider>");
  return value;
}
