# The image of the api (ADR-013 Хостинг, данни и операции), built from the root of the monorepo (dockerContext: .).
# The start command is the CMD, not the ENTRYPOINT. The api takes the background jobs itself (JOBS_ENABLED, INV-84); a
# worker of its own will run the same image and command, with the setting on there and off in the api.

FROM node:22-slim AS build
# pnpm comes from corepack, at the version pinned in package.json "packageManager".
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @invoicely/api build
# Keep only the production dependencies for the runtime image.
RUN CI=true pnpm install --frozen-lockfile --prod --offline

FROM node:22-slim AS runtime
ENV NODE_ENV=production
# The commit GET /health shows (INV-98). Render gives RENDER_GIT_COMMIT to the running service and passes its variables
# to the Docker build as build arguments; the build argument is the fallback, and the runtime value wins. Empty or
# missing is "unknown" (apps/api/src/common/config).
ARG RENDER_GIT_COMMIT
ENV RENDER_GIT_COMMIT=${RENDER_GIT_COMMIT}
COPY --from=build --chown=node:node /repo /repo
USER node
WORKDIR /repo/apps/api
# Render gives the port in PORT; apps/api/src/main.ts listens on it.
CMD ["node", "dist/main.js"]
