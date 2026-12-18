// Copies the dashboard (the app's web build) into public/app for the relay to serve.
// Build it first with: pnpm --filter @homeradar/mobile build:dashboard
import { cpSync, existsSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../../mobile/dist-web/", import.meta.url));
const to = fileURLToPath(new URL("../public/app/", import.meta.url));
rmSync(to, { recursive: true, force: true });
if (existsSync(from)) {
  cpSync(from, to, { recursive: true });
  console.log("Dashboard copied to public/app.");
} else {
  mkdirSync(to, { recursive: true });
  writeFileSync(`${to}index.html`, "<!doctype html><title>HomeRadar</title><p>The dashboard wasn't built. Run pnpm relay:deploy from the HomeRadar folder.</p>");
  console.warn("No dashboard build found (apps/mobile/dist-web): the relay will work, but without the dashboard.");
}
