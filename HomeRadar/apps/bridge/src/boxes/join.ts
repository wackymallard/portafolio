import { spawn, type ChildProcess } from "node:child_process";
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { boxStickerName, type BoxJoin } from "@homeradar/core";
import type { BridgeStore } from "../store";
import type { DirectSource } from "./source";

/**
 * Adds a kit box from its sticker: gives it the home's Wi-Fi over Bluetooth,
 * waits for it to show up on the network, then adds it with the sticker's
 * key. The Bluetooth part is a small helper (scripts/box-wifi.py) that speaks
 * Improv, the open standard ESPHome boxes use for this. It reads one JSON
 * object, {"address","ssid","password"}, and prints one per line:
 *
 *   {"event":"found"}                       the box is there, sending the Wi-Fi details
 *   {"event":"joined"}                      it's on the Wi-Fi
 *   {"event":"error","code":"not_found"}    gave up
 *
 * The Wi-Fi password passes through: it's never saved or logged here.
 */

const PROBLEMS: Record<string, string> = {
  not_found: "Couldn't find the box over Bluetooth. Plug it in close to the HomeRadar Bridge, wait for a minute, then try again. If it has been plugged in for long, unplug it first.",
  wifi: "The box couldn't join that Wi-Fi. Check the name and password. It needs a 2.4 GHz network: boxes can't use 5 GHz.",
  no_bluetooth: "This computer's Bluetooth is off or missing.",
  failed: "Talking to the box over Bluetooth didn't work. Unplug the box, plug it in again, then try once more.",
};
const LOST = "The box joined the Wi-Fi, but the bridge can't see it there. Check both are on the same network, not a guest one, then try again.";

export interface KitBox {
  mac: string;
  key: string;
  room: string;
  ssid: string;
  password: string;
}

export interface BoxJoinOptions {
  /** The helper and its arguments; null when this computer has none. */
  command: readonly string[] | null;
  source: DirectSource;
  store: BridgeStore;
  log?: (message: string) => void;
  /** For tests. */
  helperTimeoutMs?: number;
  appearTimeoutMs?: number;
  pollMs?: number;
}

/** An ESP32's Bluetooth address is its hardware address plus 2. */
export function bluetoothAddress(mac: string): string {
  const bytes = mac.match(/../g)!.map((b) => parseInt(b, 16));
  bytes[5] = (bytes[5]! + 2) & 0xff;
  return bytes.map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
}

const byteLength = (text: string) => Buffer.byteLength(text, "utf8");

export class BoxJoinDesk {
  state: BoxJoin | null = null;
  private run: AbortController | null = null;

  constructor(private readonly options: BoxJoinOptions) {}

  /** Throws with words for the phone when it can't start; how it goes after that is in state. */
  start(input: KitBox): void {
    const mac = input.mac.toUpperCase();
    if (!/^[0-9A-F]{12}$/.test(mac)) throw new Error("That isn't a room box's sticker.");
    if (!input.room.trim()) throw new Error("Say which room the box is in.");
    // Wi-Fi's own limits; a network with no password is allowed.
    if (byteLength(input.ssid) > 32) throw new Error("That Wi-Fi name is too long.");
    if (input.password !== "" && (byteLength(input.password) < 8 || byteLength(input.password) > 64)) throw new Error("A Wi-Fi password has 8 to 64 characters.");
    if (this.run) throw new Error("A box is being added already. Finish or cancel that one first.");
    const run = (this.run = new AbortController());
    this.state = { stage: "looking", name: boxStickerName(mac), message: null };
    void this.add({ ...input, mac }, run.signal)
      .then(
        () => this.show(run, "done"),
        (error: Error) => this.show(run, "failed", error.message),
      )
      .finally(() => {
        if (this.run === run) this.run = null;
      });
  }

  /** Stops, or clears away how it went. */
  cancel(): void {
    this.run?.abort();
    this.run = null;
    this.state = null;
  }

  private show(run: AbortController, stage: BoxJoin["stage"], message: string | null = null): void {
    if (this.run === run && this.state) this.state = { ...this.state, stage, message };
  }

  private async add(box: KitBox, signal: AbortSignal): Promise<void> {
    const { source, store } = this.options;
    const run = this.run!;
    let address = await this.onNetwork(box.mac);
    if (!address) {
      if (!box.ssid) throw new Error("The box isn't on your Wi-Fi yet. Type your Wi-Fi's name and password.");
      if (!this.options.command) throw new Error("This bridge can't set up boxes over Bluetooth.");
      await this.giveWifi(box, signal, () => this.show(run, "joining"));
      this.show(run, "connecting");
      const until = Date.now() + (this.options.appearTimeoutMs ?? 60_000);
      while (!(address = await this.onNetwork(box.mac))) {
        if (signal.aborted) return;
        if (Date.now() > until) throw new Error(LOST);
        await new Promise((resolve) => setTimeout(resolve, this.options.pollMs ?? 500));
      }
    }
    if (signal.aborted) return;
    this.show(run, "connecting");
    // One that was added before only needed the new Wi-Fi.
    if (store.boxes.some((b) => b.mac.replace(/:/g, "") === box.mac)) return;
    await source.addBox({ address, key: box.key, room: box.room, kit: true });
  }

  /** Where the box is, if it answers: announcements outlive a box that left. */
  private async onNetwork(mac: string): Promise<string | null> {
    const found = this.options.source.findByMac(mac);
    if (!found) return null;
    const answers = await new Promise<boolean>((resolve) => {
      const probe = connect({ host: found.address, port: found.port, timeout: 3_000 });
      const end = (answered: boolean) => {
        probe.destroy();
        resolve(answered);
      };
      probe.once("connect", () => end(true)).once("timeout", () => end(false)).once("error", () => end(false));
    });
    return answers ? `${found.address}:${found.port}` : null;
  }

  private giveWifi(box: KitBox, signal: AbortSignal, onFound: () => void): Promise<void> {
    const log = this.options.log ?? (() => {});
    const [program, ...args] = this.options.command!;
    return new Promise((resolve, reject) => {
      const child: ChildProcess = spawn(program!, args, { stdio: ["pipe", "pipe", "ignore"] });
      const finish = (code: string | null) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        // It tidies up and stops when its input closes.
        child.stdin!.end();
        if (code === null) resolve();
        else reject(new Error(PROBLEMS[code] ?? PROBLEMS.failed!));
      };
      const stop = () => finish("failed");
      const timer = setTimeout(() => finish("failed"), this.options.helperTimeoutMs ?? 120_000);
      signal.addEventListener("abort", stop);
      child.stdin!.on("error", () => undefined);
      child.on("error", (error) => {
        log(`Box Wi-Fi helper: ${error.message}`);
        finish("failed");
      });
      createInterface({ input: child.stdout! })
        .on("line", (line) => {
          let event: { event?: unknown; code?: unknown };
          try {
            event = JSON.parse(line) as typeof event;
          } catch {
            return;
          }
          if (event?.event === "found") onFound();
          else if (event?.event === "joined") {
            log("A room box joined the Wi-Fi");
            finish(null);
          } else if (event?.event === "error") finish(typeof event.code === "string" ? event.code : "failed");
        })
        .on("close", () => finish("failed"));
      // On its input, not its command line, where other programs could see it.
      child.stdin!.write(`${JSON.stringify({ address: bluetoothAddress(box.mac), ssid: box.ssid, password: box.password })}\n`);
    });
  }
}
