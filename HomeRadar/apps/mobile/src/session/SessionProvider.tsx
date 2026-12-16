import {
  createHomeConfig,
  DEFAULT_FLOOR_NAMES,
  createEmptyFloor,
  DemoConnection,
  sampleHouse,
  type ConnectionStatus,
  type Floor,
  type HomeConfig,
  type HomeConnection,
  type Snapshot,
} from "@homeradar/core";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HOUSEHOLD } from "@/household";
import { loadPlan, savePlan } from "@/storage/planStore";

/**
 * "demo": the fictional sample house, simulated.
 * "home": your uploaded floor plans; simulated until the bridge arrives in milestone 2.
 */
export type SessionMode = "demo" | "home";

export interface SessionValue {
  mode: SessionMode | null;
  config: HomeConfig | null;
  snapshot: Snapshot | null;
  status: ConnectionStatus;
  paused: boolean;
  /** Floors of your own house, saved on this phone. */
  homeFloors: Floor[];
  planLoaded: boolean;
  hasHomePlan: boolean;
  /** Draw uploaded plans dark-adapted to the theme, or in their own colours. */
  darkPlan: boolean;
  setDarkPlan(dark: boolean): void;
  startDemo(): void;
  startHome(): void;
  stop(): void;
  setPaused(paused: boolean): void;
  saveHomeFloor(floor: Floor): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

function defaultFloors(): Floor[] {
  return DEFAULT_FLOOR_NAMES.map((f) => createEmptyFloor(f.id, f.name, f.level));
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<SessionMode | null>(null);
  const [config, setConfig] = useState<HomeConfig | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [paused, setPausedState] = useState(false);
  const [homeFloors, setHomeFloors] = useState<Floor[]>(defaultFloors);
  const [planLoaded, setPlanLoaded] = useState(false);
  const [darkPlan, setDarkPlanState] = useState(true);
  const darkPlanRef = useRef(true);

  const connectionRef = useRef<HomeConnection | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const pausedRef = useRef(false);
  const pendingRef = useRef<Snapshot | null>(null);
  const homeFloorsRef = useRef(homeFloors);
  homeFloorsRef.current = homeFloors;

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

  const connect = useCallback(
    (nextMode: SessionMode, nextConfig: HomeConfig) => {
      disconnect();
      const connection = new DemoConnection({ config: nextConfig, seed: nextMode === "demo" ? 7 : 21 });
      connectionRef.current = connection;
      unsubscribeRef.current = connection.subscribe((event) => {
        if (event.type === "config") setConfig(event.config);
        else if (event.type === "status") setStatus(event.status);
        else if (pausedRef.current) pendingRef.current = event.snapshot;
        else setSnapshot(event.snapshot);
      });
      setMode(nextMode);
      setSnapshot(null);
      void connection.connect();
    },
    [disconnect],
  );

  useEffect(() => disconnect, [disconnect]);

  const startDemo = useCallback(() => connect("demo", sampleHouse), [connect]);

  const startHome = useCallback(
    () => connect("home", createHomeConfig("My house", HOUSEHOLD, homeFloorsRef.current)),
    [connect],
  );

  const stop = useCallback(() => {
    disconnect();
    setMode(null);
    setConfig(null);
    setSnapshot(null);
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
      // Restart the simulation so it walks through the new rooms.
      if (mode === "home") connect("home", createHomeConfig("My house", HOUSEHOLD, floors));
    },
    [connect, mode],
  );

  const setDarkPlan = useCallback((dark: boolean) => {
    darkPlanRef.current = dark;
    setDarkPlanState(dark);
    void savePlan({ version: 1, floors: homeFloorsRef.current, darkPlan: dark });
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      mode,
      config,
      snapshot,
      status,
      paused,
      homeFloors,
      planLoaded,
      hasHomePlan: homeFloors.some((f) => Boolean(f.image) || f.rooms.length > 0),
      darkPlan,
      setDarkPlan,
      startDemo,
      startHome,
      stop,
      setPaused,
      saveHomeFloor,
    }),
    [
      mode,
      config,
      snapshot,
      status,
      paused,
      homeFloors,
      planLoaded,
      darkPlan,
      setDarkPlan,
      startDemo,
      startHome,
      stop,
      setPaused,
      saveHomeFloor,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside <SessionProvider>");
  return value;
}
