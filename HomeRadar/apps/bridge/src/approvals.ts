import { randomBytes } from "node:crypto";
import { MAX_PENDING_PAIRINGS, PAIR_APPROVAL_TTL_MS, type PairDeniedReason } from "@homeradar/core";

/**
 * Phones asking to pair (milestone 7), waiting for Approve on the setup page.
 * Each one sits on its own open WebSocket; ClientHub owns those and hands the
 * desk two callbacks. Nothing here is saved: a restart clears the list.
 */

export interface PendingPairing {
  id: string;
  /** What the phone calls itself ("iPhone"), or "A phone". */
  label: string;
  /** The 6 digits shown on the phone too. */
  code: string;
  /** Its address on the home network. */
  remote: string;
  createdAt: number;
}

interface Entry extends PendingPairing {
  approve(): Promise<void>;
  deny(reason: PairDeniedReason): void;
}

export class PairingDesk {
  private entries = new Map<string, Entry>();
  private changes = 0;

  get full(): boolean {
    return this.entries.size >= MAX_PENDING_PAIRINGS;
  }

  list(now = Date.now()): PendingPairing[] {
    return [...this.entries.values()]
      .filter((e) => now - e.createdAt < PAIR_APPROVAL_TTL_MS)
      .map(({ id, label, code, remote, createdAt }) => ({ id, label, code, remote, createdAt }));
  }

  add(request: Omit<PendingPairing, "id">, handlers: Pick<Entry, "approve" | "deny">): string {
    const id = randomBytes(9).toString("base64url");
    this.entries.set(id, { ...request, ...handlers, id });
    this.changed();
    return id;
  }

  /** The phone hung up or the request ran out of time. */
  remove(id: string): void {
    if (this.entries.delete(id)) this.changed();
  }

  /** Returns false if the request is gone (the phone gave up, or it expired). */
  async approve(id: string): Promise<boolean> {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    this.changed();
    await entry.approve();
    return true;
  }

  deny(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    this.changed();
    entry.deny("denied");
    return true;
  }

  /** Goes up whenever a request arrives or leaves: the setup page reloads when it changes. */
  get revision(): number {
    return this.changes;
  }

  private changed(): void {
    this.changes += 1;
  }
}
