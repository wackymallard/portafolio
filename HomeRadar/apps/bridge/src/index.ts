import { loadConfig } from "./config";
import { startBridgeServer } from "./server";

const config = loadConfig();

if (config.mode !== "demo") {
  console.error(
    "HomeRadar Bridge: Home Assistant mode arrives in milestone 2. Set the mode option (or BRIDGE_MODE) to 'demo' for now.",
  );
  process.exit(1);
}

const server = await startBridgeServer({
  port: config.port,
  host: config.host,
  bridgeName: config.bridgeName,
  mode: "demo",
});

console.log(`HomeRadar Bridge (demo) listening on http://${config.host}:${server.port}  ws path /ws`);
console.log(`Home Assistant: ${config.haUrl ?? "not configured"}; token ${config.haToken ? "present" : "absent"}`);

const shutdown = async () => {
  await server.close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
