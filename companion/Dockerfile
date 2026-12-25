FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src src
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    EVERKEEP_CONTAINER=1 \
    EVERKEEP_COMPANION_DIR=/config \
    EVERKEEP_FOLDER=/clips
WORKDIR /app
# The companion uses only Node built-ins, so no third-party packages are needed at runtime.
COPY --from=build /app/package.json ./
COPY --from=build /app/dist/companion dist/companion
RUN mkdir -p /config /clips && chown node:node /config /clips
USER node
HEALTHCHECK --interval=60s --timeout=10s --start-period=30s CMD ["node", "dist/companion/main.js", "status"]
ENTRYPOINT ["node", "dist/companion/main.js"]
CMD ["start"]
