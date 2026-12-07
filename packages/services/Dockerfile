# Online services image (accounts, lobby, fair play). Build from the repository root:
#   docker build -f packages/services/Dockerfile -t spectrum-services .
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
COPY packages/services packages/services
RUN npm run build -w @spectrum/services

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/spectrum.db
COPY --from=build /src/packages/services/dist ./dist
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "--disable-warning=ExperimentalWarning", "dist/services.mjs"]
