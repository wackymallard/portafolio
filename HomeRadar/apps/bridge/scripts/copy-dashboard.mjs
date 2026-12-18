// Puts the dashboard (the app's web build) next to the add-on's bundle, so the bridge serves it at /app/.
// Build it first with: pnpm --filter @homeradar/mobile build:dashboard
import { cpSync, existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../../mobile/dist-web/", import.meta.url));
const to = fileURLToPath(new URL("../addon/app/web/", import.meta.url));
rmSync(to, { recursive: true, force: true });
if (existsSync(from)) {
  cpSync(from, to, { recursive: true });
  console.log("Dashboard copied to addon/app/web.");
} else {
  console.warn("No dashboard build found (apps/mobile/dist-web): the add-on will work, but without the wall-screen dashboard.");
}
