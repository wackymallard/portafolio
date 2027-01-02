import { createConnection, type Socket } from "node:net";
import { createInterface } from "node:readline";
import type { KitStatus } from "@homeradar/core";
import { isKitStatus } from "@homeradar/core";

/**
 * The kit's Raspberry Pi itself: its Wi-Fi and its updates. Those need rights
 * the bridge doesn't have, so a small program on the card looks after them
 * (kit/card/layer/homeradar-kit.d/…/homeradar-system.py) and the bridge asks it over a socket.
 * Only a bridge on a kit's card has one.
 */
const ANSWER_MS = 90_000;

export class KitSystem {
  private socket: Socket | null = null;
  private timer: NodeJS.Timeout | null = null;
  private current: KitStatus | null = null;
  private stopped = false;
  private lastId = 0;
  private waiting = new Map<number, { resolve(): void; reject(error: Error): void; timer: NodeJS.Timeout }>();

  constructor(
    private readonly path: string,
    private readonly log: (message: string) => void = () => {},
    private readonly retryMs = 2_000,
  ) {}

  /** Null until it has answered. */
  get state(): KitStatus | null {
    return this.current;
  }

  start(): void {
    const socket = createConnection(this.path);
    this.socket = socket;
    createInterface({ input: socket })
      .on("line", (line) => this.hear(line))
      .on("error", () => undefined);
    socket.on("error", (error) => {
      if (this.current) this.log(`The kit's system program: ${error.message}`);
    });
    socket.on("close", () => {
      this.current = null;
      this.giveUp();
      if (!this.stopped) this.timer = setTimeout(() => this.start(), this.retryMs);
    });
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.socket?.destroy();
    this.giveUp();
  }

  /** Throws with words for the phone when it can't be done. */
  ask(request: { do: "wifi_join"; ssid: string; password: string } | { do: "wifi_clear" | "update_check" | "update" }): Promise<void> {
    const socket = this.socket;
    if (!socket || !this.current) return Promise.reject(new Error("This bridge can't do that right now."));
    const id = ++this.lastId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error("That took too long. Try again."));
      }, ANSWER_MS);
      this.waiting.set(id, { resolve, reject, timer });
      socket.write(`${JSON.stringify({ id, ...request })}\n`);
    });
  }

  private hear(line: string): void {
    let message: { status?: unknown; id?: unknown; ok?: unknown; message?: unknown };
    try {
      message = JSON.parse(line) as typeof message;
    } catch {
      return;
    }
    if (isKitStatus(message.status)) this.current = message.status;
    const waiting = this.waiting.get(message.id as number);
    if (!waiting) return;
    this.waiting.delete(message.id as number);
    clearTimeout(waiting.timer);
    if (message.ok === true) waiting.resolve();
    else waiting.reject(new Error(typeof message.message === "string" && message.message ? message.message : "That didn't work. Try again."));
  }

  private giveUp(): void {
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new Error("The bridge is busy restarting something. Try again in a minute."));
    }
    this.waiting.clear();
  }
}
