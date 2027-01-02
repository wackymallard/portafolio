import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { BoxUpdate } from "@homeradar/core";
import type { BridgeStore } from "../store";
import { KIT_PROJECT } from "./finder";
import { OtaError, sendProgram, type OtaProblem, type OtaTarget } from "./ota";
import type { DirectSource } from "./source";

/**
 * New programs for kit boxes. They come with the bridge's own software: a
 * folder holding the program and room-box.json, which says what it is (made
 * by esphome/kit/make-box.py pack). Nothing is downloaded, and nothing is
 * sent to a box until an owner taps Update.
 */

export const PROGRAM_FILE = "room-box.json";

export interface BoxProgramFile {
  version: string;
  image: Buffer;
}

const VERSION = /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/;

export function isNewer(version: string, than: string): boolean {
  const a = VERSION.exec(version);
  const b = VERSION.exec(than);
  if (!a || !b) return false;
  for (let i = 1; i <= 3; i++) if (Number(a[i]) !== Number(b[i])) return Number(a[i]) > Number(b[i]);
  return false;
}

/** The program in this folder, or null with a word in the log when it can't be used. */
export async function readBoxProgram(dir: string, log: (message: string) => void = () => {}): Promise<BoxProgramFile | null> {
  try {
    const about = JSON.parse(await readFile(join(dir, PROGRAM_FILE), "utf8")) as Record<string, unknown>;
    if (about.project !== KIT_PROJECT || typeof about.version !== "string" || !VERSION.test(about.version)) throw new Error(`${PROGRAM_FILE} isn't for kit boxes`);
    if (typeof about.file !== "string" || basename(about.file) !== about.file) throw new Error(`${PROGRAM_FILE} names no program`);
    const image = await readFile(join(dir, about.file));
    if (createHash("sha256").update(image).digest("hex") !== about.sha256) throw new Error(`${about.file} is damaged`);
    return { version: about.version, image };
  } catch (error) {
    log(`No room box updates: ${(error as Error).message}`);
    return null;
  }
}

const PROBLEMS: Record<OtaProblem, string> = {
  unreachable: "The box didn't answer. Check it's plugged in, then try again.",
  wrong_key: "The box refused its key. Remove it, then add it again with its sticker.",
  not_encrypted: "The box can't take updates safely. It has to be programmed again with a cable.",
  no_space: "The new program doesn't fit on this box.",
  damaged: "The program didn't arrive in one piece. Try again.",
  refused: "The box didn't accept the update.",
  lost: "The connection to the box dropped. It's still running what it had: try again, with the box nearer the Wi-Fi.",
};

export interface BoxUpdatesOptions {
  source: DirectSource;
  store: BridgeStore;
  program: BoxProgramFile | null;
  log?: (message: string) => void;
  /** For tests. */
  send?: (target: OtaTarget, image: Buffer, onProgress: (percent: number) => void) => Promise<void>;
  restartTimeoutMs?: number;
  pollMs?: number;
}

export class BoxUpdates {
  private readonly going = new Map<string, BoxUpdate>();
  private busy = false;

  constructor(private readonly options: BoxUpdatesOptions) {}

  state(id: string): BoxUpdate | null {
    const going = this.going.get(id);
    if (going && going.stage !== "failed") return going;
    const { program } = this.options;
    const running = this.options.source.running(id);
    // It never came back after an update: that has to stay on show.
    if (going && !running) return going;
    // A box programmed from ESPHome has its Wi-Fi and key inside its program: this one would wipe them.
    if (!program || running?.program.project !== KIT_PROJECT || !isNewer(program.version, running.program.version)) return null;
    return going ?? { version: program.version, stage: "available", percent: 0, message: null };
  }

  /** Throws with words for the phone when it can't start; how it goes after that is in state. */
  start(id: string): void {
    const { program, source, store } = this.options;
    const box = store.boxes.find((b) => b.id === id);
    const running = source.running(id);
    if (!box || !program || !running || this.state(id) === null) throw new Error("There's no update for this box right now.");
    if (this.busy) throw new Error("Another box is updating. Wait until it's done.");
    this.busy = true;
    const show = (stage: BoxUpdate["stage"], percent = 0, message: string | null = null) =>
      this.going.set(id, { version: program.version, stage, percent, message });
    show("sending");
    const log = this.options.log ?? (() => {});
    log(`Room box ${box.name}: updating from ${running.program.version} to ${program.version}`);
    void (async () => {
      await (this.options.send ?? sendProgram)({ host: running.host, key: box.key }, program.image, (percent) => show("sending", percent));
      show("restarting", 100);
      const until = Date.now() + (this.options.restartTimeoutMs ?? 120_000);
      while (source.running(id)?.program.version !== program.version) {
        if (!store.boxes.some((b) => b.id === id)) return;
        if (Date.now() > until) throw new Error("The box took the update but hasn't come back with it. Unplug it, plug it in again, and wait for a minute.");
        await new Promise((resolve) => setTimeout(resolve, this.options.pollMs ?? 500));
      }
      this.going.delete(id);
      log(`Room box ${box.name}: now on ${program.version}`);
    })()
      .catch((error: Error) => {
        log(`Room box ${box.name}: update failed (${error.message})`);
        show("failed", 0, error instanceof OtaError ? PROBLEMS[error.code] : error.message);
      })
      .finally(() => {
        this.busy = false;
        if (!store.boxes.some((b) => b.id === id)) this.going.delete(id);
      });
  }
}
