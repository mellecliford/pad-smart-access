FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV CI=1
ENV DATABASE_URL=
COPY package.json package-lock.json ./
RUN npm install --no-audit --no-fund
COPY . .
ENV NITRO_PRESET=node-server
RUN node scripts/with-app-env.mjs ./node_modules/.bin/vite build

FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0
ENV NITRO_PRESET=node-server
COPY --from=build /app/.output ./.output
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=build /app/scripts/migration-plan.mjs ./scripts/migration-plan.mjs
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY scripts/docker-entrypoint.sh ./scripts/docker-entrypoint.sh
ARG PAD_IMAGE_REV=19
RUN echo "image rev ${PAD_IMAGE_REV}" && chmod +x ./scripts/docker-entrypoint.sh
EXPOSE 8080
CMD ["./scripts/docker-entrypoint.sh"]
