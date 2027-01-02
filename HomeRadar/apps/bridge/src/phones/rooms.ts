/**
 * Which room a phone is in, from how strongly each room box hears it: the
 * box that hears it best wins. Bluetooth strength jumps about, and walls and
 * bodies only ever weaken it, so each box is judged by the better of its
 * recent readings, and the phone has to sound clearly closer to another box
 * for a few seconds before it changes room.
 */

/** Tune these once real hardware is in. */
export const PHONE_ROOM_LIMITS = {
  /** Readings older than this don't count. Locked iPhones can be quiet for several seconds. */
  windowMs: 12_000,
  /** Another room must be this much stronger to win. */
  marginDb: 5,
  /** ...for this long. */
  holdMs: 3_000,
  /**
   * ...or this long when there's nothing to compare with: the first guess, or
   * the room it was in isn't hearing it. A box can miss a sleepy phone by chance.
   */
  silentHoldMs: 12_000,
  /** Heard by no box for this long: not home. Until then the phone stays where it was. */
  awayMs: 120_000,
} as const;

export type PhoneRoomLimits = { [K in keyof typeof PHONE_ROOM_LIMITS]: number };

interface Reading {
  at: number;
  rssi: number;
}

export interface HeardBy {
  boxId: string;
  rssi: number;
}

export class PhoneRoomPicker {
  private readings = new Map<string, Reading[]>();
  private current: string | null = null;
  private candidate: { room: string; since: number } | null = null;
  private heardAt: number | null = null;
  private readonly startedAt: number;

  constructor(
    now: number,
    private readonly limits: PhoneRoomLimits = PHONE_ROOM_LIMITS,
  ) {
    this.startedAt = now;
  }

  hear(boxId: string, rssi: number, now: number): void {
    // 0 and positive values, and 127, are how radios say "no reading".
    if (!(rssi < 0 && rssi >= -127)) return;
    const list = this.readings.get(boxId) ?? [];
    list.push({ at: now, rssi });
    this.readings.set(boxId, list);
    this.heardAt = now;
  }

  /** How well each box hears the phone now, best first. */
  heardBy(now: number): HeardBy[] {
    const heard: HeardBy[] = [];
    for (const [boxId, list] of this.readings) {
      const recent = list.filter((r) => now - r.at < this.limits.windowMs);
      if (recent.length === 0) {
        this.readings.delete(boxId);
        continue;
      }
      this.readings.set(boxId, recent);
      const sorted = recent.map((r) => r.rssi).sort((a, b) => b - a);
      // The upper quartile: near the best, but not one lucky spike.
      heard.push({ boxId, rssi: sorted[Math.floor((sorted.length - 1) / 4)]! });
    }
    return heard.sort((a, b) => b.rssi - a.rssi || a.boxId.localeCompare(b.boxId));
  }

  /** The room's name, "not_home", or "unknown" just after starting. Call about once a second. */
  room(now: number, roomOf: (boxId: string) => string | undefined): string {
    const byRoom = new Map<string, number>();
    for (const { boxId, rssi } of this.heardBy(now)) {
      const room = roomOf(boxId);
      if (room !== undefined && !byRoom.has(room)) byRoom.set(room, rssi);
    }
    const best = [...byRoom][0];
    if (!best) {
      this.candidate = null;
      if (now - (this.heardAt ?? this.startedAt) < this.limits.awayMs) return this.current ?? "unknown";
      this.current = null;
      return "not_home";
    }
    const [room, rssi] = best;
    const here = this.current === null ? undefined : byRoom.get(this.current);
    if (room === this.current || (here !== undefined && rssi - here < this.limits.marginDb)) {
      this.candidate = null;
    } else if (this.candidate?.room !== room) {
      this.candidate = { room, since: now };
    } else if (now - this.candidate.since >= (here === undefined ? this.limits.silentHoldMs : this.limits.holdMs)) {
      this.current = room;
      this.candidate = null;
    }
    return this.current ?? "unknown";
  }
}
