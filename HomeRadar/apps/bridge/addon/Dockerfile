# Home Assistant's Alpine base image, for Raspberry Pi (aarch64) and PCs (amd64).
# Supervisor 2026.04 and later build apps from this file alone (no build.yaml,
# no BUILD_FROM), so the base is named here. 3.25-2026.12.0 is Alpine 3.25,
# whose nodejs package is Node.js 26 (the bridge needs 22 or later).
FROM ghcr.io/home-assistant/base:3.25-2026.12.0

ARG BUILD_VERSION
LABEL io.hass.version="${BUILD_VERSION}" io.hass.type="app" io.hass.arch="aarch64|amd64"

RUN apk add --no-cache nodejs

WORKDIR /app
# app/index.mjs is the bundled bridge: run `pnpm addon` first.
COPY app/ /app/

ENV NODE_ENV=production
CMD ["node", "/app/index.mjs"]
