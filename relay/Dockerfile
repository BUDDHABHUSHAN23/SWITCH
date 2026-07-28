# syntax=docker/dockerfile:1.7

# Multi-stage: build TS in one stage, ship only dist/ + prod deps in the second.
# Node 20-alpine keeps the runtime image small (~50 MB); non-root user by default.

FROM node:20-alpine AS build
WORKDIR /build
COPY relay/package.json relay/package-lock.json* ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci
COPY relay/tsconfig.json ./
COPY relay/src ./src
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    LOG_FORMAT=json \
    LOG_LEVEL=info \
    PORT=8787 \
    SIM_HTML_PATH=/app/sim/phone-sim.html

COPY relay/package.json relay/package-lock.json* ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev && \
    apk add --no-cache tini curl wget
COPY --from=build /build/dist ./dist

# Copy the sim (relay serves it from /sim). Build context is repo root.
COPY tools/phone-sim.html /app/sim/phone-sim.html

# Non-root
RUN addgroup -S mobilevs && adduser -S mobilevs -G mobilevs && chown -R mobilevs /app
USER mobilevs

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1:${PORT:-8787}/health >/dev/null || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/server.js"]
