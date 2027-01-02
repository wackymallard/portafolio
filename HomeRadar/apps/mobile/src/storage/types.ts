import type { Floor, HaArea, ImageMime, PlanSyncRecord, SubscriptionInfo, UnitSystem } from "@homeradar/core";

/** Show radar dots nobody's phone accounts for, as "Person or pet", or hide them. */
export type UnknownDots = "show" | "hide";

/** What the phone keeps about your house between launches. */
export interface StoredPlan {
  version: 1;
  floors: Floor[];
  /** Draw uploaded plans dark-adapted (true) or in their own colours. */
  darkPlan?: boolean;
  /** Feet and inches or metres; unset means "from the phone's region". */
  units?: UnitSystem;
  /** Dots the radars see that no phone accounts for (a visitor, a pet): show them or not. Unset means show. */
  unknownDots?: UnknownDots;
  /** Which bridge revision this plan matches (see PlanSync). */
  sync?: PlanSyncRecord;
  /**
   * Home Assistant's areas (id and name) from the last time the bridge was
   * reached, so rooms keep their area when the plan is edited away from home.
   */
  areas?: HaArea[];
  /**
   * The bridge's plan (milestone 8) the last time it was reached, so the
   * start screen can show it and a plan can be bought away from home.
   */
  subscription?: SubscriptionInfo;
  /** The bridge reads the room boxes itself, with no Home Assistant, as it said last time. */
  direct?: boolean;
}

export interface PickedImage {
  uri: string;
  width: number;
  height: number;
}

/** A floor plan picture saved on the phone, named by its fingerprint. */
export interface StoredImage {
  uri: string;
  hash: string;
  bytes: number;
}

export interface ImageFile {
  bytes: Uint8Array;
  mime: ImageMime;
}
