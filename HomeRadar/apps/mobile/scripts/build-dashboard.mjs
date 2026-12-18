// Builds the wall-screen dashboard: the app's web version, served under /app
// by the bridge (home network) and by your relay (anywhere).
// Output: apps/mobile/dist-web. `pnpm relay:deploy` and the bridge's add-on build copy it from there.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const result = spawnSync("npx", ["expo", "export", "--platform", "web", "--output-dir", "dist-web", "--clear"], {
  cwd,
  stdio: "inherit",
  shell: process.platform === "win32",
  // No usage statistics sent to Expo while building.
  env: { ...process.env, HOMERADAR_WEB_BASE: "/app", EXPO_NO_TELEMETRY: "1" },
});
process.exit(result.status ?? 1);
