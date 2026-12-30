# syntax=docker/dockerfile:1
# Mehrstufiges Image nach ADR 0004. Nur linux/amd64. Bauen aus dem Repo-Wurzelordner:
#   docker build -f docker/Dockerfile -t kartei-affchen:local .

ARG NODE_IMAGE=node:26-trixie-slim

FROM ${NODE_IMAGE} AS deps
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# Optional: Zertifikat hinter einem abfangenden Proxy, nur beim Bauen als Secret "ca" (landet nicht im Image):
#   docker build --secret id=ca,src=<ca-bundle.crt> ...
# pnpm-Version aus package.json (packageManager), Corepack gibt es ab Node 25 nicht mehr.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml /app/
WORKDIR /app
RUN --mount=type=cache,target=/root/.npm --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    npm install -g "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"
RUN --mount=type=cache,target=/pnpm/store --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm fetch --store-dir /pnpm/store

FROM deps AS build
COPY . /app
RUN --mount=type=cache,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --store-dir /pnpm/store
RUN pnpm exec turbo run build --filter=@kartei/server --filter=@kartei/web
# Derselbe Stand für die App, sie holt ihn sich von hier (ADR 0043).
RUN pnpm --filter @kartei/web run pack:app
# --legacy: pnpm 10 verlangt sonst inject-workspace-packages. Der Store ist gefüllt, --prefer-offline
# holt nur noch Metadaten nach.
RUN --mount=type=cache,target=/pnpm/store --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm --filter @kartei/server deploy --prod --legacy --prefer-offline --store-dir /pnpm/store /out \
    && cp -r apps/web/dist /out/public

FROM ${NODE_IMAGE} AS runtime
RUN mkdir -p /data/media && chown node:node /data /data/media
WORKDIR /app
COPY --from=build --chown=node:node /out /app
USER node
ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=512 \
    PORT=3000 \
    MEDIA_DIR=/data/media
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["node", "dist/healthcheck.js"]
ARG APP_VERSION=0.0.0-dev
ARG APP_REVISION=unknown
ENV APP_VERSION=${APP_VERSION}
LABEL org.opencontainers.image.title="Kartei-Äffchen" \
      org.opencontainers.image.source="https://github.com/lucasschueller/kartei-affchen" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_REVISION}"
# Der Einstieg ist dist/main.js (dist/index.js exportiert nur die Bibliotheks-API).
CMD ["node", "dist/main.js"]
