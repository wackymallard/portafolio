// Builds the wall-screen dashboard: the app's web version, served under /app
// by the bridge (home network) and by your relay (anywhere).
// Output: apps/mobile/dist-web. `pnpm relay:deploy` and the bridge's add-on build copy it from there.
import { spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const result = spawnSync("npx", ["expo", "export", "--platform", "web", "--output-dir", "dist-web", "--clear"], {
  cwd,
  stdio: "inherit",
  shell: process.platform === "win32",
  // No usage statistics sent to Expo while building.
  env: { ...process.env, HOMERADAR_WEB_BASE: "/app", EXPO_NO_TELEMETRY: "1" },
});
if (result.status !== 0) process.exit(result.status ?? 1);

// The icon a tablet uses for "Add to Home Screen", and the colour of its status bar.
const out = new URL("../dist-web/", import.meta.url);
copyFileSync(new URL("../assets/images/apple-touch-icon.png", import.meta.url), new URL("apple-touch-icon.png", out));
const indexUrl = new URL("index.html", out);
const html = readFileSync(indexUrl, "utf8");
const head = [
  '<link rel="apple-touch-icon" href="/app/apple-touch-icon.png" />',
  '<meta name="apple-mobile-web-app-title" content="HomeRadar" />',
  '<meta name="theme-color" content="#0F1419" />',
].join("\n    ");
if (!html.includes("apple-touch-icon")) {
  writeFileSync(indexUrl, html.replace("</head>", `    ${head}\n  </head>`));
}
