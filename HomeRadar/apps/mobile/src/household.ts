import { createPerson, type Person } from "@homeradar/core";

/**
 * The people tracked in "My house" mode. In milestone 2 this list comes from
 * the bridge instead (it reads your Home Assistant setup), so this file goes
 * away. Juan's phone is sensor.juan_phone_area in Bermuda.
 */
export const HOUSEHOLD: Person[] = [createPerson("Juan", 0, "sensor.juan_phone_area")];
