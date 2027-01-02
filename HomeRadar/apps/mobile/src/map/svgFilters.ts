/**
 * SVG filters compute in linear RGB unless told otherwise, which turns the
 * dark-plan colour matrix grey. react-native-svg's types don't list this
 * attribute, but the web renderer passes it through to the DOM.
 */
export const SRGB = { colorInterpolationFilters: "sRGB" } as Record<string, string>;
