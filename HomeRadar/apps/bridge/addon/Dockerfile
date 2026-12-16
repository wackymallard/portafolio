ARG BUILD_FROM
FROM $BUILD_FROM

# Alpine 3.21 ships Node.js 22.
RUN apk add --no-cache nodejs

WORKDIR /app
# app/index.mjs is the bundled bridge: run `pnpm --filter @homeradar/bridge build` first.
COPY app/ /app/

ENV NODE_ENV=production
CMD ["node", "/app/index.mjs"]
