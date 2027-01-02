import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { KitStatus } from "@homeradar/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KitSystem } from "./system";

const STATUS: KitStatus = {
  wifi: { mode: "own", ssid: null, networks: [{ ssid: "Casa", signal: 80, secure: true }], join: null },
  update: { version: "1.0.0", can: false, available: null, stage: "idle", percent: 0, message: null },
};
const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 400 && !check(); i += 1) await new Promise((r) => setTimeout(r, 5));
  expect(check()).toBe(true);
};

describe("the kit's system program, from the bridge", () => {
  let dir: string;
  let server: Server;
  let sockets: Socket[];
  let heard: Record<string, unknown>[];
  let kit: KitSystem;
  let answer: (request: Record<string, unknown>) => object | null;
  const say = (value: unknown) => sockets.at(-1)!.write(`${JSON.stringify(value)}\n`);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-kit-"));
    sockets = [];
    heard = [];
    answer = (r) => ({ id: r.id, ok: true, message: "" });
    server = createServer((socket) => {
      sockets.push(socket);
      socket.on("data", (data) => {
        const request = JSON.parse(data.toString()) as Record<string, unknown>;
        heard.push(request);
        const reply = answer(request);
        if (reply) say(reply);
      });
      socket.on("error", () => undefined);
      say({ status: STATUS });
    });
    await new Promise<void>((r) => server.listen(join(dir, "s"), r));
    kit = new KitSystem(join(dir, "s"), () => undefined, 10);
    kit.start();
    await waitFor(() => kit.state !== null);
  });
  afterEach(async () => {
    kit.stop();
    server.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("knows how the Pi is connected, and passes on what it's asked", async () => {
    expect(kit.state).toEqual(STATUS);
    say({ status: { ...STATUS, wifi: { ...STATUS.wifi, mode: "nonsense" } } });
    say({ status: { ...STATUS, wifi: { ...STATUS.wifi, mode: "wifi", ssid: "Casa" } } });
    await waitFor(() => kit.state?.wifi.mode === "wifi");
    await kit.ask({ do: "wifi_join", ssid: "Casa", password: "12345678" });
    expect(heard).toEqual([{ id: 1, do: "wifi_join", ssid: "Casa", password: "12345678" }]);
    answer = (r) => ({ id: r.id, ok: false, message: "No." });
    await expect(kit.ask({ do: "update" })).rejects.toThrow("No.");
  });

  it("comes back when that program restarts", async () => {
    answer = () => null;
    const asked = kit.ask({ do: "update_check" });
    asked.catch(() => undefined);
    await waitFor(() => heard.length === 1);
    sockets.at(-1)!.destroy();
    await expect(asked).rejects.toThrow(/restarting/);
    expect(kit.state).toBeNull();
    await expect(kit.ask({ do: "update" })).rejects.toThrow(/right now/);
    await waitFor(() => kit.state !== null);
  });
});
