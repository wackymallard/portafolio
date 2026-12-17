import type { HaState } from "@homeradar/core";

/**
 * Home Assistant's `subscribe_entities` sends states in a compressed form:
 *
 *   { a: { "<entity>": { s, a, lc, lu? } } }      added (full state)
 *   { c: { "<entity>": { "+": {...}, "-": {...} } } }  changed (diff)
 *   { r: ["<entity>"] }                           removed
 *
 * `lc` / `lu` are last_changed / last_updated in seconds; `lu` is left out
 * when it equals `lc`. We store times as epoch milliseconds.
 */

interface CompressedState {
  s?: unknown;
  a?: Record<string, unknown>;
  lc?: number;
  lu?: number;
}

interface CompressedDiff {
  "+"?: CompressedState;
  "-"?: { a?: string[] };
}

export interface EntitiesEvent {
  a?: Record<string, CompressedState>;
  c?: Record<string, CompressedDiff>;
  r?: string[];
}

const seconds = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) : undefined);

/** Applies one event to the state map. Returns the entity ids that changed. */
export function applyEntitiesEvent(states: Map<string, HaState>, event: EntitiesEvent): string[] {
  const changed: string[] = [];
  for (const [entityId, full] of Object.entries(event.a ?? {})) {
    const lastChanged = seconds(full.lc);
    states.set(entityId, {
      entity_id: entityId,
      state: String(full.s ?? ""),
      attributes: { ...(full.a ?? {}) },
      last_changed: lastChanged,
      last_updated: seconds(full.lu) ?? lastChanged,
    });
    changed.push(entityId);
  }
  for (const [entityId, diff] of Object.entries(event.c ?? {})) {
    const current = states.get(entityId);
    if (!current) continue;
    const next: HaState = { ...current, attributes: { ...current.attributes } };
    const plus = diff["+"];
    if (plus) {
      if (plus.s !== undefined) next.state = String(plus.s);
      if (plus.a) Object.assign(next.attributes, plus.a);
      const lc = seconds(plus.lc);
      const lu = seconds(plus.lu);
      if (lc !== undefined) {
        next.last_changed = lc;
        next.last_updated = lu ?? lc;
      } else if (lu !== undefined) {
        next.last_updated = lu;
      }
    }
    for (const key of diff["-"]?.a ?? []) delete next.attributes[key];
    states.set(entityId, next);
    changed.push(entityId);
  }
  for (const entityId of event.r ?? []) {
    if (states.delete(entityId)) changed.push(entityId);
  }
  return changed;
}
