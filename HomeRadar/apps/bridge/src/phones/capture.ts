import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { PhoneKeyCapture } from "@homeradar/core";

/**
 * Gets a phone's Bluetooth key by pairing with it. A phone only gives its key
 * to something it pairs with, and only the system's Bluetooth service sees it
 * arrive, in a file that needs administrator rights to read. So a small
 * helper (scripts/phone-key.py) does that part, started when someone asks and
 * gone when it's done. It prints one JSON object per line:
 *
 *   {"event":"ready","name":"HomeRadar 4821"}   showing up in the phone's Bluetooth settings
 *   {"event":"key","irk":"<32 hex digits>"}     paired; this is the key
 *   {"event":"error","code":"timeout"}          gave up
 *
 * It stops when its input closes: the bridge may not stop a program that runs
 * with more rights than its own.
 */

const PROBLEMS: Record<string, string> = {
  timeout: "Nobody paired in time. Try again, and keep the phone near the HomeRadar box.",
  no_bluetooth: "This computer's Bluetooth is off or missing.",
  no_key: "The phone paired but didn't give a key. In its Bluetooth settings, forget HomeRadar, then try again.",
  failed: "Bluetooth pairing didn't work. Turn the phone's Bluetooth off and on, then try again.",
};
/** A little longer than the helper's own limit. */
const GIVE_UP_MS = 200_000;

export class PhoneKeyDesk {
  private current: PhoneKeyCapture | null = null;
  private child: ChildProcess | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    /** The helper and its arguments; null when this computer has none. */
    private readonly command: readonly string[] | null,
    private readonly keep: (name: string, key: string) => Promise<void>,
    private readonly log: (message: string) => void = () => {},
  ) {}

  get state(): PhoneKeyCapture | "idle" | null {
    return this.command ? (this.current ?? "idle") : null;
  }

  start(nameText: string): void {
    const name = nameText.trim().slice(0, 40);
    if (!this.command) throw new Error("This bridge can't pair with phones over Bluetooth.");
    if (!name) throw new Error("Say whose phone it is.");
    if (this.child) throw new Error("A phone is being added already. Finish or cancel that one first.");
    this.current = { stage: "starting", name, deviceName: null, message: null };
    const [program, ...args] = this.command;
    const child = spawn(program!, args, { stdio: ["pipe", "pipe", "ignore"] });
    this.child = child;
    this.timer = setTimeout(() => this.finish(child, "timeout"), GIVE_UP_MS);
    child.stdin!.on("error", () => undefined);
    child.on("error", (error) => {
      this.log(`Phone key helper: ${error.message}`);
      this.finish(child, "failed");
    });
    createInterface({ input: child.stdout! })
      .on("line", (line) => void this.hear(child, line))
      .on("close", () => this.finish(child, "failed"));
    this.log("Waiting for a phone to pair over Bluetooth");
  }

  /** Stops waiting, or clears away the last result. */
  cancel(): void {
    const child = this.child;
    this.release();
    this.current = null;
    child?.stdin?.end();
  }

  private async hear(child: ChildProcess, line: string): Promise<void> {
    if (child !== this.child || !this.current) return;
    let event: { event?: unknown; name?: unknown; irk?: unknown; code?: unknown };
    try {
      event = JSON.parse(line) as typeof event;
    } catch {
      return;
    }
    if (event?.event === "ready" && typeof event.name === "string") {
      this.current = { ...this.current, stage: "waiting", deviceName: event.name };
    } else if (event?.event === "error") {
      this.finish(child, typeof event.code === "string" ? event.code : "failed");
    } else if (event?.event === "key" && typeof event.irk === "string") {
      const current = this.current;
      this.release();
      try {
        await this.keep(current.name, event.irk);
        this.current = { ...current, stage: "done" };
        this.log("A phone gave its key over Bluetooth");
      } catch (error) {
        this.current = { ...current, stage: "failed", message: (error as Error).message };
      }
      child.stdin?.end();
    }
  }

  private finish(child: ChildProcess, code: string): void {
    if (child !== this.child || !this.current) return;
    this.release();
    this.current = { ...this.current, stage: "failed", message: PROBLEMS[code] ?? PROBLEMS.failed! };
    child.stdin?.end();
  }

  private release(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.child = null;
  }
}
