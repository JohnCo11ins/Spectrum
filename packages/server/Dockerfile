# Headless dedicated server image. Build from the repository root:
#   docker build -f packages/server/Dockerfile -t spectrum-server .
FROM node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/services/package.json packages/services/
COPY packages/testkit/package.json packages/testkit/
COPY packages/client/package.json packages/client/
RUN npm ci --ignore-scripts
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/server packages/server
COPY packages/services packages/services
RUN npm run build -w @spectrum/server

FROM node:22-slim
ENV NODE_ENV=production PORT=7777
WORKDIR /app
COPY --from=build /src/packages/server/dist ./dist
USER node
EXPOSE 7777
HEALTHCHECK --interval=10s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# One match per container on 1 to 2 vCPUs. V8's default concurrent GC keeps collection pauses
# out of most ticks (--single-threaded-gc put every pause into the tick: worse p99).
CMD ["node", "--enable-source-maps", "dist/server.mjs"]
