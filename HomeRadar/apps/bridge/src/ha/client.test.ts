import { afterEach, describe, expect, it } from "vitest";
import type { HaState } from "@homeradar/core";
import { applyEntitiesEvent } from "./compressed";
import { HomeAssistantClient } from "./client";
import { startFakeHomeAssistant, type FakeHomeAssistant } from "../testing/fakeHomeAssistant";

const waitFor = async (check: () => boolean, ms = 3_000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("Timed out waiting");
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("applyEntitiesEvent", () => {
  it("adds, changes and removes entities", () => {
    const states = new Map<string, HaState>();
    expect(applyEntitiesEvent(states, { a: { "sensor.x": { s: "Kitchen", a: { friendly_name: "X" }, lc: 100 } } })).toEqual(["sensor.x"]);
    expect(states.get("sensor.x")).toMatchObject({ state: "Kitchen", last_changed: 100_000, last_updated: 100_000 });

    applyEntitiesEvent(states, { c: { "sensor.x": { "+": { s: "Office", lc: 200, a: { extra: 1 } } } } });
    expect(states.get("sensor.x")).toMatchObject({ state: "Office", last_changed: 200_000, attributes: { friendly_name: "X", extra: 1 } });

    applyEntitiesEvent(states, { c: { "sensor.x": { "+": { lu: 250 }, "-": { a: ["extra"] } } } });
    expect(states.get("sensor.x")).toMatchObject({ state: "Office", last_changed: 200_000, last_updated: 250_000 });
    expect(states.get("sensor.x")?.attributes).toEqual({ friendly_name: "X" });

    // A diff for an entity we never saw is ignored.
    expect(applyEntitiesEvent(states, { c: { "sensor.unknown": { "+": { s: "1" } } } })).toEqual([]);
    expect(applyEntitiesEvent(states, { r: ["sensor.x"] })).toEqual(["sensor.x"]);
    expect(states.size).toBe(0);
  });
});

describe("HomeAssistantClient", () => {
  let ha: FakeHomeAssistant | undefined;
  let client: HomeAssistantClient | undefined;

  afterEach(async () => {
    client?.stop();
    await ha?.close();
    client = ha = undefined;
  });

  it("logs in, loads the registries and follows watched entities", async () => {
    ha = await startFakeHomeAssistant({
      token: "good-token",
      states: {
        "sensor.juan_phone_area": { state: "Kitchen", attributes: { friendly_name: "Juan Phone Area" } },
        "light.kitchen": { state: "on" },
      },
      areas: [{ area_id: "kitchen", name: "Kitchen" }],
      entities: [{ entity_id: "sensor.juan_phone_area", platform: "bermuda" }],
    });
    client = new HomeAssistantClient({ url: ha.url, token: "good-token" });
    let discoveries = 0;
    client.on("discovery", () => discoveries++);
    client.start();
    await waitFor(() => client!.status === "connected");
    expect(client.haVersion).toBe("2026.12.0");
    expect(client.registries.areas).toEqual([{ area_id: "kitchen", name: "Kitchen" }]);
    expect(client.states.get("sensor.juan_phone_area")?.state).toBe("Kitchen");
    expect(discoveries).toBe(1);

    const changes: string[][] = [];
    client.on("states", (ids) => changes.push(ids));
    await client.setWatched(["sensor.juan_phone_area"]);
    await waitFor(() => changes.length >= 1);
    ha.setState("sensor.juan_phone_area", "Office");
    await waitFor(() => client!.states.get("sensor.juan_phone_area")?.state === "Office");
    ha.setState("light.kitchen", "off");
    await new Promise((r) => setTimeout(r, 50));
    expect(changes.flat()).not.toContain("light.kitchen");

    ha.fireRegistryUpdated();
    await waitFor(() => discoveries === 2, 4_000);
  });

  it("treats Home Assistant's pong as an answer and stays connected", async () => {
    ha = await startFakeHomeAssistant({ token: "t", states: {} });
    const logs: string[] = [];
    client = new HomeAssistantClient({
      url: ha.url,
      token: "t",
      pingIntervalMs: 30,
      commandTimeoutMs: 100,
      log: (m) => logs.push(m),
    });
    client.start();
    await waitFor(() => client!.status === "connected");
    // Several pings come and go; none may time out.
    await new Promise((r) => setTimeout(r, 400));
    expect(logs.filter((m) => m.includes("stopped answering"))).toEqual([]);
    expect(ha.connectionCount()).toBe(1);
    expect(client.status).toBe("connected");
  });

  it("reports a rejected token", async () => {
    ha = await startFakeHomeAssistant({ token: "good-token", states: {} });
    client = new HomeAssistantClient({ url: ha.url, token: "wrong" });
    client.start();
    await waitFor(() => client!.status === "auth_failed");
    expect(client.statusMessage).toMatch(/rejected/);
  });

  it("reconnects and resubscribes after Home Assistant restarts", async () => {
    ha = await startFakeHomeAssistant({ token: "t", states: { "sensor.juan_phone_area": { state: "Kitchen" } } });
    client = new HomeAssistantClient({ url: ha.url, token: "t", minRetryMs: 20 });
    client.start();
    await waitFor(() => client!.status === "connected");
    await client.setWatched(["sensor.juan_phone_area"]);
    ha.dropConnections();
    await waitFor(() => client!.status !== "connected");
    await waitFor(() => client!.status === "connected");
    await new Promise((r) => setTimeout(r, 50));
    ha.setState("sensor.juan_phone_area", "Garage");
    await waitFor(() => client!.states.get("sensor.juan_phone_area")?.state === "Garage");
  });
});
