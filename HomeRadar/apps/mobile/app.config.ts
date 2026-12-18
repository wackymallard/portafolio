/// <reference types="node" />
import path from "node:path";
import type { ExpoConfig } from "expo/config";
import { withAndroidManifest, type ConfigPlugin } from "expo/config-plugins";

// One .env at the monorepo root holds every setting (see .env.example).
try {
  process.loadEnvFile(path.resolve(__dirname, "../../.env"));
} catch {
  // No .env yet: fall back to the defaults below.
}

// Replace with an identifier you own before building for the App Store.
const bundleId = process.env.APP_BUNDLE_ID || "com.example.homeradar";

const CAMERA_TEXT =
  "HomeRadar uses the camera only to scan the pairing code shown by your HomeRadar Bridge. Nothing is recorded or saved.";

/**
 * The bridge speaks ws:// on your home network: it has no certificate a phone
 * would trust, and every message is already encrypted end to end by the app
 * (see docs/PRIVACY.md). Android blocks plain connections by default, so allow them.
 */
const withLocalCleartext: ConfigPlugin = (config) =>
  withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (app) app.$["android:usesCleartextTraffic"] = "true";
    return mod;
  });

const config: ExpoConfig = {
  name: "HomeRadar",
  slug: "homeradar",
  scheme: "homeradar",
  version: "0.2.0",
  orientation: "portrait",
  userInterfaceStyle: "dark",
  backgroundColor: "#0F1419",
  ios: {
    bundleIdentifier: bundleId,
    supportsTablet: true,
    infoPlist: {
      NSLocalNetworkUsageDescription:
        "HomeRadar connects to the HomeRadar Bridge on your home network to show where people are on your floor plan. This data stays on your network.",
      NSBonjourServices: ["_homeradar._tcp"],
      // Plain ws:// to the bridge on the local network only (messages are encrypted by the app).
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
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
        // Same text as expo-camera's: `false` here would delete the camera permission it adds.
        cameraPermission: CAMERA_TEXT,
        microphonePermission: false,
      },
    ],
    [
      "expo-camera",
      {
        cameraPermission: CAMERA_TEXT,
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      "expo-secure-store",
      {
        // Pairing keys are never synced or backed up off the device.
        configureAndroidBackup: true,
        faceIDPermission: false,
      },
    ],
    ["expo-splash-screen", { backgroundColor: "#0F1419" }],
  ],
  experiments: {
    typedRoutes: true,
    // The wall-screen build (pnpm build:dashboard) is served under /app by the bridge and the relay.
    ...(process.env.HOMERADAR_WEB_BASE ? { baseUrl: process.env.HOMERADAR_WEB_BASE } : {}),
  },
};

export default withLocalCleartext(config);
