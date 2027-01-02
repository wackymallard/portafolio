import { colors, radii, spacing } from "@homeradar/core";

export { colors, radii, spacing };

/** Font family names as registered by useFonts in app/_layout.tsx. */
export const fontFamily = {
  body: "Inter_400Regular",
  bodyMedium: "Inter_500Medium",
  bodySemiBold: "Inter_600SemiBold",
  heading: "SpaceGrotesk_600SemiBold",
  headingBold: "SpaceGrotesk_700Bold",
} as const;
