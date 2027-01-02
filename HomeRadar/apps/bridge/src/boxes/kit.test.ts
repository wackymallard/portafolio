import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { createHandshake, EncryptionKeyInvalidError, type EspHomeClient, type EspHomeClientOptions } from "esphome-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BridgeStore, STORE_FILE } from "../store";
import type { FoundBox } from "./finder";
import { bluetoothAddress, BoxJoinDesk, type KitBox } from "./join";
import { sendProgram } from "./ota";
import { DirectSource } from "./source";
import { BoxUpdates, isNewer, PROGRAM_FILE, readBoxProgram } from "./updates";

const KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
const OTHER_KEY = "QRTIErOb/fcE9Ukd/5qA3RGYMn0Y+p06U58SCtOXvPc=";
const MAC = "063569ABF679";
const WIFI_PASSWORD = "a very private password";

const waitFor = async (check: () => boolean, ms = 4_000) => {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
};
const listen = (server: Server) => new Promise<number>((r) => server.listen(0, "127.0.0.1", () => r((server.address() as AddressInfo).port)));

/** The box's side of ESPHome's update protocol. */
function fakeBox(options: { key?: string; features?: number; refuseAt?: number; dropAfter?: number } = {}) {
  const got: { image: Buffer | null; acked: boolean } = { image: null, acked: false };
  const server = createServer((socket: Socket) => {
    let buffer = Buffer.alloc(0);
    let wake: () => void = () => {};
    socket.on("data", (d) => ((buffer = Buffer.concat([buffer, d])), wake()));
    socket.on("error", () => undefined);
    const read = async (n: number) => {
      while (buffer.length < n) await new Promise<void>((r) => (wake = r));
      const out = Buffer.from(buffer.subarray(0, n));
      buffer = buffer.subarray(n);
      return out;
    };
    const frame = (b: Buffer) => socket.write(Buffer.concat([Buffer.from([1, b.length >> 8, b.length & 255]), b]));
    const readFrame = async () => read((await read(3)).readUInt16BE(1));
    void (async () => {
      const features = options.features ?? 0x1c;
      const magic = await read(5);
      socket.write(Buffer.from([0, 2]));
      const asked = (await read(1))[0]!;
      socket.write(Buffer.from([0x48, features]));
      if (!(features & 4)) return;
      const prologue = Buffer.concat([Buffer.from("NoiseOTAInit"), magic, Buffer.from([0, 2, asked, 0x48, features])]);
      const noise = createHandshake({ role: "responder", psk: Buffer.from(options.key ?? KEY, "base64"), prologue });
      try {
        noise.readMessage((await readFrame()).subarray(1));
      } catch {
        frame(Buffer.concat([Buffer.from([1]), Buffer.from("Handshake MAC failure")]));
        return;
      }
      frame(Buffer.concat([Buffer.from([0]), noise.writeMessage()]));
      const none = Buffer.alloc(0);
      const say = (b: number) => frame(noise.sendCipher!.EncryptWithAd(none, Buffer.from([b])));
      const hear = async () => noise.receiveCipher!.DecryptWithAd(none, await readFrame());
      say(0x41);
      expect([...(await hear())]).toEqual([0]);
      const length = (await hear()).readUInt32BE();
      const full = features & 8 ? (await hear()).readUInt32BE() : length;
      if (options.refuseAt) return void say(options.refuseAt);
      say(0x42);
      const md5 = (await hear()).toString();
      say(0x43);
      let body = Buffer.alloc(0);
      let acked = 0;
      while (body.length < length) {
        const piece = await hear();
        expect(piece.length).toBeLessThanOrEqual(1024);
        body = Buffer.concat([body, piece]);
        if (options.dropAfter && body.length > options.dropAfter) return void socket.destroy();
        if (body.length - acked >= 8192 || body.length === length) {
          acked = body.length;
          say(0x47);
        }
      }
      const image = features & 8 ? inflateRawSync(body) : body;
      expect(image.length).toBe(full);
      expect(createHash("md5").update(image).digest("hex")).toBe(md5);
      say(0x44);
      say(0x45);
      got.image = image;
      got.acked = (await hear())[0] === 0;
      socket.end();
    })();
  });
  return { server, got };
}

describe("sending a box a new program", () => {
  const image = Buffer.from(Array.from({ length: 60_000 }, (_, i) => (i * i) >> (i % 7)));
  const servers: Server[] = [];
  const send = async (options: Parameters<typeof fakeBox>[0], onProgress?: (p: number) => void) => {
    const box = fakeBox(options);
    servers.push(box.server);
    const port = await listen(box.server);
    return { got: box.got, sent: sendProgram({ host: "127.0.0.1", port, key: KEY }, image, onProgress) };
  };
  afterEach(() => servers.splice(0).forEach((s) => s.close()));

  it.each([0x1c, 0x14])("arrives whole, encrypted (box features %i)", async (features) => {
    const steps: number[] = [];
    const { got, sent } = await send({ features }, (p) => steps.push(p));
    await sent;
    await waitFor(() => got.acked);
    expect(got.image!.equals(image)).toBe(true);
    expect(steps.at(-1)).toBe(100);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });

  it("stops when the box has another key, isn't encrypted, has no room or goes away", async () => {
    await expect((await send({ key: OTHER_KEY })).sent).rejects.toMatchObject({ code: "wrong_key" });
    await expect((await send({ features: 0x18 })).sent).rejects.toMatchObject({ code: "not_encrypted" });
    await expect((await send({ refuseAt: 0x89 })).sent).rejects.toMatchObject({ code: "no_space" });
    await expect((await send({ dropAfter: 9_000 })).sent).rejects.toMatchObject({ code: "lost" });
    await expect(sendProgram({ host: "127.0.0.1", port: 1, key: KEY }, image)).rejects.toMatchObject({ code: "unreachable" });
  });
});

describe("kit boxes", () => {
  let dir: string;
  let store: BridgeStore;
  let source: DirectSource;
  let api: Server;
  let found: FoundBox[];
  let here: FoundBox;
  let program: { project: string; version: string };
  let clients: Map<string, (x: never) => void>[];
  const logs: string[] = [];
  const log = (m: string) => void logs.push(m);

  const createClient = (o: EspHomeClientOptions): EspHomeClient => {
    const handlers = new Map<string, (x: never) => void>();
    clients.push(handlers);
    return {
      on: (event: string, handler: (x: never) => void) => void handlers.set(event, handler),
      connect: async () => {
        if (o.psk !== KEY) throw new EncryptionKeyInvalidError("bad key");
      },
      deviceInfo: () => ({ name: "homeradar-box-abf679", friendlyName: "Room Box abf679", macAddress: "06:35:69:AB:F6:79", projectName: program.project, projectVersion: program.version }),
      getEntitiesWithIds: () => [{ key: 1, type: "text_sensor", name: "Target 1 XY", id: "x" }],
      bluetooth: { available: false },
      disconnect: () => undefined,
      disconnectAsync: async () => undefined,
    } as unknown as EspHomeClient;
  };
  const drop = () => clients.at(-1)!.get("lifecycle")!({ kind: "disconnect" } as never);
  const kit = (over: Partial<KitBox> = {}): KitBox => ({ mac: MAC, key: KEY, room: "Kitchen", ssid: "Home", password: WIFI_PASSWORD, ...over });
  /** A helper that writes down what it was given, then says these lines. */
  const helper = (...events: object[]) => [
    process.execPath,
    "-e",
    `process.stdin.once("data",(d)=>{require("fs").writeFileSync(${JSON.stringify(join(dir, "asked"))},d);${events.map((e) => `console.log(${JSON.stringify(JSON.stringify(e))})`).join(";")}});process.stdin.resume()`,
  ];
  const desk = (command: string[] | null, appearTimeoutMs = 2_000) => new BoxJoinDesk({ command, source, store, log, appearTimeoutMs, pollMs: 5 });
  const settled = (joins: BoxJoinDesk) => waitFor(() => joins.state?.stage === "done" || joins.state?.stage === "failed");

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-kit-"));
    store = await BridgeStore.open(dir);
    api = createServer((s) => s.on("error", () => undefined));
    here = { deviceName: "homeradar-box-abf679", name: "Room Box abf679", address: "127.0.0.1", port: await listen(api), mac: MAC, kit: true };
    found = [];
    clients = [];
    logs.length = 0;
    program = { project: "homeradar.kit_box", version: "1.0.0" };
    source = new DirectSource(store, { createClient, retryMs: 5, finder: { boxes: () => found, stop: () => undefined } });
  });
  afterEach(async () => {
    await source.stop();
    api.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("knows a box's Bluetooth address", () => {
    expect(bluetoothAddress(MAC)).toBe("06:35:69:AB:F6:7B");
    expect(bluetoothAddress("0635690000FF")).toBe("06:35:69:00:00:01");
  });

  it("gives a box its Wi-Fi, waits for it to show up, then adds it", async () => {
    const joins = desk(helper({ event: "found" }, { event: "joined" }));
    joins.start(kit());
    expect(joins.state).toEqual({ stage: "looking", name: "Room Box abf679", message: null });
    expect(() => joins.start(kit())).toThrow(/already/);
    await waitFor(() => joins.state!.stage === "connecting");
    expect(JSON.parse(await readFile(join(dir, "asked"), "utf8"))).toEqual({ address: "06:35:69:AB:F6:7B", ssid: "Home", password: WIFI_PASSWORD });
    found = [here];
    await settled(joins);
    expect(joins.state).toMatchObject({ stage: "done", message: null });
    expect(store.boxes).toEqual([expect.objectContaining({ id: "room_box_abf679", name: "Kitchen box", room: "Kitchen", host: "127.0.0.1", port: here.port, key: KEY })]);
    expect(await readFile(join(dir, STORE_FILE), "utf8")).not.toContain(WIFI_PASSWORD);
    expect(logs.join("\n")).not.toMatch(new RegExp(`${WIFI_PASSWORD}|${KEY.slice(0, 20)}`));
    joins.cancel();
    expect(joins.state).toBeNull();
  });

  it("skips Bluetooth for a box that's on the Wi-Fi already", async () => {
    found = [here];
    const joins = desk(null);
    joins.start(kit({ ssid: "", password: "" }));
    await settled(joins);
    expect(joins.state!.stage).toBe("done");
  });

  it("only changes the Wi-Fi of a box it has already", async () => {
    found = [here];
    await source.addBox({ address: `127.0.0.1:${here.port}`, key: KEY, room: "Kitchen", kit: true });
    found = [];
    const joins = desk(helper({ event: "found" }, { event: "joined" }));
    joins.start(kit({ room: "Office" }));
    await waitFor(() => joins.state!.stage === "connecting");
    found = [here];
    await settled(joins);
    expect(joins.state!.stage).toBe("done");
    expect(store.boxes.map((b) => b.room)).toEqual(["Kitchen"]);
  });

  it("says what went wrong", async () => {
    const fails = async (command: string[] | null, input: KitBox, message: RegExp) => {
      const joins = desk(command, 50);
      joins.start(input);
      await settled(joins);
      expect(joins.state).toMatchObject({ stage: "failed", message: expect.stringMatching(message) as string });
    };
    await fails(helper({ event: "error", code: "not_found" }), kit(), /Couldn't find the box/);
    await fails(helper({ event: "found" }, { event: "error", code: "wifi" }), kit(), /2\.4 GHz/);
    await fails(helper({ event: "found" }, { event: "joined" }), kit(), /can't see it there/);
    await fails(["/no/such/helper"], kit(), /didn't work/);
    await fails(null, kit(), /can't set up boxes/);
    await fails(helper(), kit({ ssid: "" }), /isn't on your Wi-Fi yet/);
    // Announced, but gone.
    found = [{ ...here, port: 1 }];
    await fails(null, kit({ ssid: "" }), /isn't on your Wi-Fi yet/);
    found = [here];
    await fails(null, kit({ key: OTHER_KEY }), /refused that key/);
    const joins = desk(null);
    expect(() => joins.start(kit({ mac: "zz" }))).toThrow(/sticker/);
    expect(() => joins.start(kit({ room: " " }))).toThrow(/room/);
    expect(() => joins.start(kit({ password: "short" }))).toThrow(/8 to 64/);
    expect(() => joins.start(kit({ ssid: "ñ".repeat(17) }))).toThrow(/too long/);
  });

  it("can be cancelled halfway", async () => {
    const joins = desk(helper({ event: "found" }));
    joins.start(kit());
    await waitFor(() => joins.state!.stage === "joining");
    joins.cancel();
    found = [here];
    await new Promise((r) => setTimeout(r, 50));
    expect(joins.state).toBeNull();
    expect(store.boxes).toEqual([]);
  });

  describe("updates", () => {
    const newer = { version: "1.1.0", image: Buffer.from("new program") };
    const connected = async () => {
      found = [here];
      await source.addBox({ address: `127.0.0.1:${here.port}`, key: KEY, room: "Kitchen", kit: true });
      await waitFor(() => source.boxStatus("room_box_abf679") === "connected");
    };
    const ID = "room_box_abf679";

    it("offers a newer program, sends it, and waits for the box to come back with it", async () => {
      await connected();
      const sent: unknown[] = [];
      let arrived = () => {};
      const updates = new BoxUpdates({
        source, store, log, pollMs: 5, program: newer,
        send: async (target, image, onProgress) => {
          sent.push(target, image);
          onProgress(40);
          await new Promise<void>((r) => (arrived = r));
        },
      });
      expect(updates.state(ID)).toEqual({ version: "1.1.0", stage: "available", percent: 0, message: null });
      updates.start(ID);
      expect(() => updates.start(ID)).toThrow(/updating/);
      await waitFor(() => updates.state(ID)!.percent === 40);
      expect(sent).toEqual([{ host: "127.0.0.1", key: KEY }, newer.image]);
      arrived();
      await waitFor(() => updates.state(ID)!.stage === "restarting");
      program.version = "1.1.0";
      drop();
      await waitFor(() => updates.state(ID) === null);
      expect(source.running(ID)!.program.version).toBe("1.1.0");
    });

    it("leaves alone boxes it would break, and ones that are up to date", async () => {
      program = { project: "homeradar.room_box", version: "1.0.0" };
      await connected();
      const updates = new BoxUpdates({ source, store, program: newer });
      expect(updates.state(ID)).toBeNull();
      expect(() => updates.start(ID)).toThrow(/no update/);
      expect(new BoxUpdates({ source, store, program: null }).state(ID)).toBeNull();
      expect([isNewer("1.1.0", "1.0.9"), isNewer("1.10.0", "1.9.0"), isNewer("1.0.0", "1.0.0"), isNewer("1.0.0", "1.1.0"), isNewer("x", "1.0.0")]).toEqual([true, true, false, false, false]);
    });

    it("says when a box doesn't come back, and can try again", async () => {
      await connected();
      const updates = new BoxUpdates({ source, store, pollMs: 5, restartTimeoutMs: 30, program: newer, send: async () => undefined });
      updates.start(ID);
      await waitFor(() => updates.state(ID)!.stage === "failed");
      expect(updates.state(ID)!.message).toMatch(/hasn't come back/);
      updates.start(ID);
      expect(updates.state(ID)!.stage).not.toBe("failed");
      await waitFor(() => updates.state(ID)!.stage === "failed");
    });

    it("reads the program folder, and not a damaged one", async () => {
      const about = { project: "homeradar.kit_box", version: "1.1.0", file: "room-box.bin", sha256: createHash("sha256").update(newer.image).digest("hex") };
      const write = (o: object) => writeFile(join(dir, PROGRAM_FILE), JSON.stringify(o));
      await writeFile(join(dir, "room-box.bin"), newer.image);
      await write(about);
      expect(await readBoxProgram(dir)).toEqual(newer);
      for (const wrong of [{ project: "homeradar.room_box" }, { version: "latest" }, { file: "../room-box.bin" }, { sha256: "00" }]) {
        await write({ ...about, ...wrong });
        expect(await readBoxProgram(dir, log)).toBeNull();
      }
      expect(await readBoxProgram(join(dir, "nowhere"))).toBeNull();
    });
  });
});
