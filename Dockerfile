# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Weak or unstable internet: retry downloads, and open fewer connections at once
ENV npm_config_fetch_retries=6 npm_config_fetch_retry_mintimeout=10000 npm_config_fetch_timeout=600000 npm_config_maxsockets=4

FROM base AS build
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build && rm -rf .next/cache

FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev \
  && node -e "require('@next/swc-linux-' + process.arch + '-gnu')"  # npm skips a failed optional download silently

FROM base
ENV NODE_ENV=production PORT=3000
# OCR for scanned book pages, in Persian, Arabic and English
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-fas tesseract-ocr-ara && rm -rf /var/lib/apt/lists/* \
  && mkdir -p storage results && chown node:node storage results
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY package.json next.config.ts tsconfig.json ./
COPY drizzle ./drizzle
COPY scripts ./scripts
COPY src ./src
USER node
EXPOSE 3000
HEALTHCHECK --interval=20s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "node_modules/next/dist/bin/next", "start"]
