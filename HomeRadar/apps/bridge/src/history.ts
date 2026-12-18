import { appendFile, chmod, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { HISTORY_LIMITS, VisitRecorder, isVisit, type OpenVisit, type Place, type Visit, type VisitRecorderOptions } from "@homeradar/core";

/**
 * Activity history: room visits by household members, kept on the bridge
 * for `keepDays` days and sent to a paired phone when it asks. Since
 * milestone 8 the plan sets `keepDays`: 1 (the last 24 hours) on Free.
 *
 * On disk, in <data>/history:
 *   YYYY-MM-DD.jsonl  finished visits, one JSON object per line, by the UTC
 *                     day each visit started
 *   ongoing.json      visits still going on, saved every minute so a restart
 *                     carries on the same visit
 * Files are readable by the bridge's user only. Only rooms and times are
 * kept: never positions.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** An answer bigger than this is cut, oldest visits first, to fit in one message. */
const MAX_ANSWER_CHARS = 600_000;

export interface HistoryStoreOptions {
  keepDays: number;
  /** How often to save visits still going on. Default 60 s. */
  checkpointMs?: number;
  /** How often to delete old visits. Default 1 h. */
  pruneMs?: number;
  log?: (message: string) => void;
  now?: () => number;
  /** For tests: shorter minimum stays. */
  visits?: Partial<VisitRecorderOptions>;
}

export interface HistoryQuery {
  visits: Visit[];
  /** True when older visits in the range were left out to keep the answer small. */
  truncated: boolean;
}

const dayFile = (ts: number) => `${new Date(ts).toISOString().slice(0, 10)}.jsonl`;
const FILE_NAME = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

export class HistoryStore {
  /** Finished visits, oldest start first. */
  private visits: Visit[] = [];
  private recorder: VisitRecorder;
  private writing: Promise<unknown> = Promise.resolve();
  private lastCheckpoint = "[]";
  private timers: NodeJS.Timeout[] = [];
  private readonly now: () => number;

  private constructor(
    private readonly dir: string,
    private readonly options: HistoryStoreOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.recorder = new VisitRecorder(options.visits);
  }

  static async open(dataDir: string, options: HistoryStoreOptions): Promise<HistoryStore> {
    const dir = join(dataDir, "history");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const store = new HistoryStore(dir, options);
    await store.load();
    store.timers.push(setInterval(() => void store.checkpoint(), options.checkpointMs ?? 60_000));
    store.timers.push(setInterval(() => void store.prune(), options.pruneMs ?? 60 * 60_000));
    for (const timer of store.timers) timer.unref();
    return store;
  }

  get keepDays(): number {
    return this.options.keepDays;
  }

  /** The plan changed: keep this many days from now on (fewer deletes older visits straight away). */
  async setKeepDays(days: number): Promise<void> {
    const before = this.options.keepDays;
    this.options.keepDays = days;
    if (days < before) await this.prune();
  }

  /** Visits stored, finished or not. */
  get count(): number {
    return this.visits.length + this.recorder.ongoing().length;
  }

  /** When the oldest stored visit started, or null with none. */
  get oldest(): number | null {
    const starts = [...this.visits, ...this.recorder.ongoing()].map((v) => v.start);
    return starts.length > 0 ? Math.min(...starts) : null;
  }

  /** Where everyone is now (null: not seen); finished visits are saved. */
  observe(ts: number, places: ReadonlyMap<string, Place | null>): void {
    const ended = this.recorder.observe(ts, places);
    if (ended.length > 0) this.add(ended);
  }

  /** Visits that overlap [from, to), oldest first, including those going on now (end null). */
  query(from: number, to: number): HistoryQuery {
    const all = [...this.visits, ...this.recorder.ongoing()];
    const now = this.now();
    let visits = all.filter((v) => v.start < to && (v.end ?? now) > from).sort((a, b) => a.start - b.start);
    let truncated = false;
    if (visits.length > HISTORY_LIMITS.visits) {
      visits = visits.slice(-HISTORY_LIMITS.visits);
      truncated = true;
    }
    while (visits.length > 0 && JSON.stringify(visits).length > MAX_ANSWER_CHARS) {
      visits = visits.slice(Math.ceil(visits.length / 10));
      truncated = true;
    }
    return { visits, truncated };
  }

  /** Deletes every visit, on disk too. */
  async clear(): Promise<void> {
    this.visits = [];
    this.recorder.clear();
    await this.queue(async () => {
      for (const name of await readdir(this.dir)) {
        if (FILE_NAME.test(name) || name.startsWith("ongoing.json")) await rm(join(this.dir, name), { force: true });
      }
      this.lastCheckpoint = "[]";
    });
  }

  /** Deletes one person's visits (they were removed from the household). */
  async forgetPerson(personId: string): Promise<void> {
    this.recorder.forget(personId);
    this.visits = this.visits.filter((v) => v.personId !== personId);
    await this.rewriteFiles(() => true);
    await this.checkpoint();
  }

  /** Deletes visits that ended more than `keepDays` ago, from memory and from disk. */
  async prune(): Promise<void> {
    const cutoff = this.now() - this.options.keepDays * DAY_MS;
    const before = this.visits.length;
    this.visits = this.visits.filter((v) => v.end! > cutoff);
    const removed = before - this.visits.length;
    // Files from before the cutoff day hold only old visits (unless a visit lasted for days);
    // the cutoff day's own file is rewritten when some of its visits went, so they leave the disk too.
    const cutoffFile = dayFile(cutoff);
    await this.rewriteFiles((name) => name < cutoffFile || (removed > 0 && name === cutoffFile));
    if (removed > 0) {
      const days = this.options.keepDays;
      this.options.log?.(`History: removed ${removed} visits older than ${days === 1 ? "24 hours" : `${days} days`}`);
    }
  }

  /** Saves visits going on now; call before stopping. */
  async close(): Promise<void> {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    await this.checkpoint();
    await this.writing;
  }

  /** Saves the visits going on now, if they changed. */
  async checkpoint(): Promise<void> {
    const json = JSON.stringify(this.recorder.checkpoint());
    if (json === this.lastCheckpoint) return this.writing.then(() => undefined);
    this.lastCheckpoint = json;
    await this.queue(() => writeAtomic(join(this.dir, "ongoing.json"), json));
  }

  // --- files -----------------------------------------------------------------

  private async load(): Promise<void> {
    const cutoff = this.now() - this.options.keepDays * DAY_MS;
    let skipped = 0;
    for (const name of (await readdir(this.dir)).filter((n) => FILE_NAME.test(n)).sort()) {
      const text = await readFile(join(this.dir, name), "utf8");
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        let visit: unknown;
        try {
          visit = JSON.parse(line);
        } catch {
          visit = null;
        }
        if (!isVisit(visit) || visit.end === null) {
          skipped += 1;
          continue;
        }
        if (visit.end > cutoff) this.visits.push(visit);
      }
    }
    if (skipped > 0) this.options.log?.(`History: skipped ${skipped} unreadable lines`);
    // A visit written twice (the bridge stopped mid-write) counts once.
    const seen = new Set<string>();
    this.visits = this.visits.filter((v) => {
      const key = `${v.personId}|${v.start}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    this.visits.sort((a, b) => a.start - b.start);

    let open: OpenVisit[] = [];
    let saved = "[]";
    try {
      saved = await readFile(join(this.dir, "ongoing.json"), "utf8");
      const parsed = JSON.parse(saved) as unknown;
      if (Array.isArray(parsed)) open = parsed.filter(isOpenVisit);
    } catch {
      open = [];
    }
    // Visits whose person wasn't seen for a while (the bridge was off) end where they were last seen.
    const ended = this.recorder.restore(open, this.now());
    if (ended.length > 0) this.add(ended);
    // Save what's going on now straight away, so an ended visit isn't picked up again next time.
    this.lastCheckpoint = saved;
    await this.checkpoint();
    await this.prune();
  }

  private add(added: Visit[]): void {
    const known = new Set(this.visits.map((v) => `${v.personId}|${v.start}`));
    const visits = added.filter((v) => !known.has(`${v.personId}|${v.start}`));
    if (visits.length === 0) return;
    this.visits.push(...visits);
    this.visits.sort((a, b) => a.start - b.start);
    const byFile = new Map<string, string[]>();
    for (const visit of visits) {
      const name = dayFile(visit.start);
      byFile.set(name, [...(byFile.get(name) ?? []), JSON.stringify(visit)]);
    }
    void this.queue(async () => {
      for (const [name, lines] of byFile) {
        const file = join(this.dir, name);
        await appendFile(file, `${lines.join("\n")}\n`, { mode: 0o600 });
      }
    });
  }

  /** Rewrites the day files `which` picks from what's in memory (deleting those left empty). */
  private async rewriteFiles(which: (name: string) => boolean): Promise<void> {
    // What's in memory now: visits added after this are appended by their own write, queued behind this one.
    const byFile = new Map<string, string[]>();
    for (const visit of this.visits) {
      const name = dayFile(visit.start);
      byFile.set(name, [...(byFile.get(name) ?? []), JSON.stringify(visit)]);
    }
    await this.queue(async () => {
      for (const name of await readdir(this.dir)) {
        if (!FILE_NAME.test(name) || !which(name)) continue;
        const lines = byFile.get(name);
        if (lines) await writeAtomic(join(this.dir, name), `${lines.join("\n")}\n`);
        else await rm(join(this.dir, name), { force: true });
      }
    });
  }

  /** File writes happen one at a time, in order. */
  private queue(task: () => Promise<void>): Promise<void> {
    const next = this.writing.then(task).catch((error: Error) => this.options.log?.(`History: couldn't write: ${error.message}`));
    this.writing = next;
    return next;
  }
}

function isOpenVisit(v: unknown): v is OpenVisit {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.start === "number" &&
    typeof o.lastAt === "number" &&
    isVisit({ ...(o.place as object), personId: o.personId, start: o.start, end: o.lastAt })
  );
}

async function writeAtomic(file: string, data: string): Promise<void> {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, data, { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}
