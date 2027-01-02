import { Redirect, useLocalSearchParams } from "expo-router";

/**
 * homeradar://box?… opened from outside, such as by pointing the phone's own
 * camera at a room box's sticker. Nothing happens until Add box is tapped there.
 */
export default function BoxLink() {
  const { v, m, k } = useLocalSearchParams<Record<string, string>>();
  return <Redirect href={m && k ? { pathname: "/manage", params: { box: `homeradar://box?v=${v}&m=${m}&k=${k}` } } : "/manage"} />;
}
