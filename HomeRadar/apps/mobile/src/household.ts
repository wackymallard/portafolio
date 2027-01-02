import { createPerson, type Person } from "@homeradar/core";

/**
 * Who walks around the simulated house before this phone is paired with the
 * bridge. Once paired, people come from the bridge's setup page instead.
 */
export const HOUSEHOLD: Person[] = [createPerson("Juan", 0, "sensor.juan_phone_area")];
