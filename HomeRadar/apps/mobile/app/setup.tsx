import { Redirect, useLocalSearchParams } from "expo-router";

/**
 * homeradar://setup?… opened from outside, such as by pointing the phone's own
 * camera at a bridge's sticker. Nothing happens until Pair is tapped there.
 */
export default function SetupLink() {
  const { v, b, h, p, s } = useLocalSearchParams<Record<string, string>>();
  const code = b && s ? `homeradar://setup?v=${v}&b=${b}&h=${h}&p=${p}&s=${s}` : "";
  return <Redirect href={code ? { pathname: "/pair", params: { code } } : "/"} />;
}
