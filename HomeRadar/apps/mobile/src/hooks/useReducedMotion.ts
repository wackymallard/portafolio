import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * True when the user asked the system for less motion (iOS Reduce Motion,
 * Android "Remove animations", prefers-reduced-motion on the web).
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => active && setReduced(value))
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}
