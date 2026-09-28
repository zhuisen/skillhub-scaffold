FROM node:22-alpine AS deps
ARG HTTP_PROXY=
ARG HTTPS_PROXY=
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
ARG NPM_CONFIG_REPLACE_REGISTRY_HOST=npmjs
ENV HTTP_PROXY=${HTTP_PROXY} HTTPS_PROXY=${HTTPS_PROXY} \
    NPM_CONFIG_REGISTRY=${NPM_CONFIG_REGISTRY} \
    NPM_CONFIG_REPLACE_REGISTRY_HOST=${NPM_CONFIG_REPLACE_REGISTRY_HOST}
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --registry=https://registry.npmjs.org/ --replace-registry-host=always \
    --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

FROM node:22-alpine AS builder
ARG HTTP_PROXY=
ARG HTTPS_PROXY=
ENV HTTP_PROXY=${HTTP_PROXY} HTTPS_PROXY=${HTTPS_PROXY}
# v2.6.116 — `next build` collect-page-data 会 import server module 顶部
# 触发 src/lib/auth.ts:34 `if (NODE_ENV==='production') throw AUTH_SECRET ...`，
# build 必须有合法 placeholder (>= 32 bytes 且不在 KNOWN_DEFAULT_SECRETS) 才能通过。
# 该 placeholder 只用于 build pre-render，不进 runner stage、不写 image layer。
# Runtime AUTH_SECRET 由 docker-compose env 注入 (skill-hub-nextjs container).
ARG AUTH_SECRET=build-time-placeholder-not-runtime-skillhub-2026-rotate-monthly
ENV AUTH_SECRET=${AUTH_SECRET}
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# `next build` fetches Google Fonts at build time; with the proxy env above
# the fetch can route through host's Clash proxy when running off-network.
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
# verify-image route shells out to `exiftool` to read EXIF/XMP tags. Alpine's
# package is exiftool (Perl-based), pulls in perl as a transitive dep.
RUN apk add --no-cache exiftool
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
EXPOSE 3000
CMD ["node", "server.js"]
