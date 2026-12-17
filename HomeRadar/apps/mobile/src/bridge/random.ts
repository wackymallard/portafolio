import type { RandomBytes } from "@homeradar/core";
import { getRandomBytes } from "expo-crypto";

/** Cryptographically secure random bytes from the operating system. */
export const randomBytes: RandomBytes = (length) => getRandomBytes(length);
