import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { chmod, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  imageMatchesMime,
  isImageHash,
  parseSharedPlan,
  planImageHashes,
  summarizePlan,
  type ImageMime,
  type PlanSummary,
  type SharedFloor,
  type SharedPlan,
} from "@homeradar/core";

/**
 * The floor plan every paired phone shares, in the bridge's data folder:
 *
 *   plan.json             rooms, radars and floor sizes, with a revision number
 *   plans/<sha256>.jpg    the pictures the plan uses, named by their fingerprint
 *
 * A save names the revision it was edited from; if someone saved in between,
 * it is refused and the phone asks its person which plan to keep.
 */

export const PLAN_FILE = "plan.json";
export const IMAGE_DIR = "plans";

/** Pictures kept besides the ones the plan uses (a save that's on its way, an undo). */
const SPARE_IMAGES = 12;

const EXTENSIONS: Record<ImageMime, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MIME_BY_EXTENSION = new Map(Object.entries(EXTENSIONS).map(([mime, ext]) => [ext, mime as ImageMime]));

export type PlanSaveResult =
  | { ok: true; plan: SharedPlan }
  | { ok: false; code: "conflict"; plan: SharedPlan | null }
  | { ok: false; code: "missing_image"; missing: string[] };

export interface PlanOverview extends PlanSummary {
  revision: number;
  updatedAt: number;
  updatedBy: string;
  floorNames: string[];
}

export const sha256Base64Url = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("base64url");

async function writeAtomic(file: string, data: string | Uint8Array): Promise<void> {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, data, { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}

export class PlanStore extends EventEmitter<{ change: [plan: SharedPlan | null] }> {
  /** Picture files on disk: hash → extension. */
  private images = new Map<string, string>();
  private saving: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly dir: string,
    private current: SharedPlan | null,
    /** Revisions keep counting after the plan is cleared, so an old one is never mistaken for a new one. */
    private lastRevision: number,
  ) {
    super();
  }

  static async open(dataDir: string): Promise<PlanStore> {
    const imageDir = join(dataDir, IMAGE_DIR);
    await mkdir(imageDir, { recursive: true, mode: 0o700 });
    let plan: SharedPlan | null = null;
    let lastRevision = 0;
    try {
      const saved = JSON.parse(await readFile(join(dataDir, PLAN_FILE), "utf8")) as unknown;
      plan = parseSharedPlan(saved);
      const revision = (saved as { revision?: unknown }).revision;
      if (Number.isInteger(revision) && (revision as number) > 0) lastRevision = revision as number;
    } catch {
      plan = null;
    }
    const store = new PlanStore(dataDir, plan, lastRevision);
    for (const name of await readdir(imageDir)) {
      const match = /^([A-Za-z0-9_-]{43})\.(jpg|png|webp)$/.exec(name);
      if (match) store.images.set(match[1]!, match[2]!);
      else if (name.endsWith(".tmp")) await rm(join(imageDir, name), { force: true });
    }
    return store;
  }

  get plan(): SharedPlan | null {
    return this.current;
  }

  overview(): PlanOverview | null {
    const plan = this.current;
    if (!plan) return null;
    return {
      ...summarizePlan(plan.floors),
      revision: plan.revision,
      updatedAt: plan.updatedAt,
      updatedBy: plan.updatedBy,
      floorNames: [...plan.floors].sort((a, b) => a.level - b.level).map((f) => f.name),
    };
  }

  hasImage(hash: string): boolean {
    return this.images.has(hash);
  }

  async readImage(hash: string): Promise<{ bytes: Uint8Array; mime: ImageMime } | null> {
    const ext = this.images.get(hash);
    if (!ext || !isImageHash(hash)) return null;
    try {
      const bytes = new Uint8Array(await readFile(this.imagePath(hash, ext)));
      return { bytes, mime: MIME_BY_EXTENSION.get(ext)! };
    } catch {
      this.images.delete(hash);
      return null;
    }
  }

  /** Stores a picture after checking it is what it claims to be. */
  async writeImage(hash: string, mime: ImageMime, bytes: Uint8Array): Promise<void> {
    if (!isImageHash(hash) || sha256Base64Url(bytes) !== hash) throw new Error("The picture arrived damaged.");
    if (!imageMatchesMime(bytes, mime)) throw new Error("That isn't a JPEG, PNG or WebP picture.");
    if (this.images.has(hash)) return;
    const ext = EXTENSIONS[mime];
    await writeAtomic(this.imagePath(hash, ext), bytes);
    this.images.set(hash, ext);
    await this.pruneImages();
  }

  /** Saves a plan edited from `baseRevision` (0 when there was none). Saves run one at a time. */
  save(baseRevision: number, floors: SharedFloor[], updatedBy: string, now = Date.now()): Promise<PlanSaveResult> {
    const run = this.saving.then(() => this.saveNow(baseRevision, floors, updatedBy, now));
    this.saving = run.catch(() => {});
    return run;
  }

  /** Forgets the shared plan and its pictures (setup page). */
  async clear(): Promise<void> {
    await this.saving;
    await writeAtomic(join(this.dir, PLAN_FILE), JSON.stringify({ cleared: true, revision: this.lastRevision }));
    this.current = null;
    this.emit("change", null);
    for (const [hash, ext] of [...this.images]) {
      await rm(this.imagePath(hash, ext), { force: true });
      this.images.delete(hash);
    }
  }

  private async saveNow(baseRevision: number, floors: SharedFloor[], updatedBy: string, now: number): Promise<PlanSaveResult> {
    const revision = this.current?.revision ?? 0;
    if (baseRevision !== revision) return { ok: false, code: "conflict", plan: this.current };
    const missing = planImageHashes(floors).filter((hash) => !this.images.has(hash));
    if (missing.length > 0) return { ok: false, code: "missing_image", missing };
    const plan: SharedPlan = { revision: Math.max(revision, this.lastRevision) + 1, updatedAt: now, updatedBy: updatedBy.slice(0, 80), floors };
    await writeAtomic(join(this.dir, PLAN_FILE), JSON.stringify(plan));
    this.current = plan;
    this.lastRevision = plan.revision;
    this.emit("change", plan);
    await this.pruneImages();
    return { ok: true, plan };
  }

  /** Deletes the oldest pictures the plan doesn't use, keeping a few spare. */
  private async pruneImages(): Promise<void> {
    const used = new Set(this.current ? planImageHashes(this.current.floors) : []);
    const spare: { hash: string; ext: string; mtime: number }[] = [];
    for (const [hash, ext] of this.images) {
      if (used.has(hash)) continue;
      try {
        spare.push({ hash, ext, mtime: (await stat(this.imagePath(hash, ext))).mtimeMs });
      } catch {
        this.images.delete(hash);
      }
    }
    spare.sort((a, b) => b.mtime - a.mtime);
    for (const old of spare.slice(SPARE_IMAGES)) {
      await rm(this.imagePath(old.hash, old.ext), { force: true });
      this.images.delete(old.hash);
    }
  }

  private imagePath(hash: string, ext: string): string {
    return join(this.dir, IMAGE_DIR, `${hash}.${ext}`);
  }
}
