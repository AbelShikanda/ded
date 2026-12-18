# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY . .
ARG VITE_BASE=/
ENV VITE_BASE=${VITE_BASE}
RUN npm run build \
  && npm prune --omit=dev

FROM node:22-bookworm-slim AS api
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8400 \
    HOST=0.0.0.0
WORKDIR /app
RUN useradd --system --uid 10001 --create-home ded \
  && mkdir -p /data /backups \
  && chown -R ded:ded /data /backups
COPY --from=build --chown=ded:ded /app/node_modules ./node_modules
COPY --from=build --chown=ded:ded /app/package.json ./package.json
COPY --from=build --chown=ded:ded /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build --chown=ded:ded /app/packages/shared/dist ./packages/shared/dist
COPY --from=build --chown=ded:ded /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=ded:ded /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=ded:ded /app/scripts/backup-api.mjs ./scripts/backup-api.mjs
WORKDIR /app/apps/api
USER ded
EXPOSE 8400
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8400/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]

FROM nginx:1.27-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
