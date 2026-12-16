import type { NextConfig } from "next";

const config: NextConfig = {
  // packages/core ships TypeScript source.
  transpilePackages: ["@homeradar/core"],
  // A wall-tablet dashboard on the local network: no telemetry, no image CDN.
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default config;
