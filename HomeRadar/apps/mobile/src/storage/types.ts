import type { Floor } from "@homeradar/core";

/** What the phone keeps about your house between launches. */
export interface StoredPlan {
  version: 1;
  floors: Floor[];
  /** Draw uploaded plans dark-adapted (true) or in their own colours. */
  darkPlan?: boolean;
}

export interface PickedImage {
  uri: string;
  width: number;
  height: number;
}
