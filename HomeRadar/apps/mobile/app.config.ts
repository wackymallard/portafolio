/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ExpoConfig } from "expo/config";
import { withAndroidManifest, type ConfigPlugin } from "expo/config-plugins";

// One .env at the monorepo root holds every setting (see .env.example).
try {
  process.loadEnvFile(path.resolve(__dirname, "../../.env"));
} catch {
  // No .env yet: fall back to the defaults below.
}

/**
 * Store settings that Expo's build servers also need. They live in release.json
 * (committed, nothing secret) because the build servers don't get your .env.
 */
const release = JSON.parse(readFileSync(path.resolve(__dirname, "release.json"), "utf8")) as {
  bundleId: string;
  easProjectId: string;
  expoOwner: string;
  /** RevenueCat's public SDK keys (milestone 8). Empty: the app can't sell plans (the Plans screen says so). */
  revenueCat?: { appleApiKey?: string; googleApiKey?: string };
  privacyPolicyUrl?: string;
  termsUrl?: string;
};
if (/^sk_/.test(release.revenueCat?.appleApiKey ?? "") || /^sk_/.test(release.revenueCat?.googleApiKey ?? "")) {
  throw new Error("apps/mobile/release.json has a RevenueCat secret key (sk_...). Put the public SDK keys there (appl_... and goog_...), and the secret one only in Cloudflare.");
}
const PLACEHOLDER_ID = "com.example.homeradar";
const bundleId = release.bundleId || PLACEHOLDER_ID;
// Test builds (an Android APK, the iOS Simulator) can use the placeholder; a
// store build can't, because the ID is permanent once it's on a store.
if (bundleId === PLACEHOLDER_ID && process.env.EAS_BUILD_PROFILE === "production") {
  throw new Error(
    "Set your own bundle ID in apps/mobile/release.json before a store build (README: Building for the App Store and Google Play).",
  );
}

const CAMERA_TEXT =
  "HomeRadar uses the camera only to scan the codes on your HomeRadar Bridge and room boxes. Nothing is recorded or saved.";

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
  version: "1.0.0",
  orientation: "portrait",
  userInterfaceStyle: "dark",
  backgroundColor: "#0F1419",
  // Drawn by scripts/render-icons.mjs (pnpm --filter @homeradar/mobile icons).
  icon: "./assets/images/icon.png",
  ...(release.expoOwner ? { owner: release.expoOwner } : {}),
  extra: {
    ...(release.easProjectId ? { eas: { projectId: release.easProjectId } } : {}),
    revenueCat: { appleApiKey: release.revenueCat?.appleApiKey ?? "", googleApiKey: release.revenueCat?.googleApiKey ?? "" },
    privacyPolicyUrl: release.privacyPolicyUrl ?? "",
    termsUrl: release.termsUrl ?? "",
  },
  ios: {
    bundleIdentifier: bundleId,
    supportsTablet: true,
    // Build numbers are counted by EAS (eas.json: appVersionSource "remote").
    icon: {
      light: "./assets/images/icon.png",
      dark: "./assets/images/icon-dark.png",
      tinted: "./assets/images/icon-tinted.png",
    },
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
      // Plans (milestone 8): purchases are kept by RevenueCat under the bridge's
      // account ID. Matches the label in docs/PRIVACY.md.
      NSPrivacyCollectedDataTypes: [
        {
          NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypePurchaseHistory",
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
        },
        {
          NSPrivacyCollectedDataType: "NSPrivacyCollectedDataTypeUserID",
          NSPrivacyCollectedDataTypeLinked: true,
          NSPrivacyCollectedDataTypeTracking: false,
          NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
        },
      ],
    },
  },
  android: {
    package: bundleId,
    // Added by React Native's template but unused here: picking a floor plan uses
    // Android's photo picker and file chooser, which need no storage permission.
    blockedPermissions: [
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
    ],
    adaptiveIcon: {
      foregroundImage: "./assets/images/adaptive-foreground.png",
      backgroundImage: "./assets/images/adaptive-background.png",
      monochromeImage: "./assets/images/adaptive-monochrome.png",
    },
  },
  web: {
    bundler: "metro",
    output: "single",
    favicon: "./assets/images/favicon.png",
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
    [
      "expo-splash-screen",
      {
        image: "./assets/images/splash.png",
        imageWidth: 160,
        resizeMode: "contain",
        backgroundColor: "#0F1419",
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    // The wall-screen build (pnpm build:dashboard) is served under /app by the bridge and the relay.
    ...(process.env.HOMERADAR_WEB_BASE ? { baseUrl: process.env.HOMERADAR_WEB_BASE } : {}),
  },
};

export default withLocalCleartext(config);
