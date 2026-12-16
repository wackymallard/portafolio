/// <reference types="node" />
import path from "node:path";
import type { ExpoConfig } from "expo/config";

// One .env at the monorepo root holds every setting (see .env.example).
try {
  process.loadEnvFile(path.resolve(__dirname, "../../.env"));
} catch {
  // No .env yet: fall back to the defaults below.
}

// Replace with an identifier you own before building for the App Store.
const bundleId = process.env.APP_BUNDLE_ID || "com.example.homeradar";

const config: ExpoConfig = {
  name: "HomeRadar",
  slug: "homeradar",
  scheme: "homeradar",
  version: "0.1.0",
  orientation: "portrait",
  userInterfaceStyle: "dark",
  backgroundColor: "#0F1419",
  ios: {
    bundleIdentifier: bundleId,
    supportsTablet: true,
    infoPlist: {
      // Used from milestone 2, when the app finds and talks to the bridge.
      NSLocalNetworkUsageDescription:
        "HomeRadar connects to the HomeRadar Bridge on your home network to show where people are on your floor plan. This data stays on your network.",
      NSBonjourServices: ["_homeradar._tcp"],
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: [],
    },
  },
  android: {
    package: bundleId,
  },
  web: {
    bundler: "metro",
    output: "single",
  },
  plugins: [
    "expo-router",
    [
      "expo-image-picker",
      {
        photosPermission:
          "HomeRadar opens your photo library so you can choose a picture of your floor plan. Only the picture you pick is used, and it stays on this device.",
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    ["expo-splash-screen", { backgroundColor: "#0F1419" }],
  ],
  experiments: {
    typedRoutes: true,
  },
};

export default config;
