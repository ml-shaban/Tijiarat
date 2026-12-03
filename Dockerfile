# syntax=docker/dockerfile:1
# One image per app. NEXT_PUBLIC_* are baked in at build time; the defaults are the production domains.
#   docker build --build-arg APP=admin --build-arg NEXT_PUBLIC_API_URL=https://api.tijiarat.nextbridgeintelligence.com/api/v1 -t tijiarat-admin .
FROM node:22-bookworm-slim AS build
ARG NEXT_PUBLIC_API_URL=https://api.tijiarat.nextbridgeintelligence.com/api/v1
ARG NEXT_PUBLIC_WEB_URL=https://tijiarat.nextbridgeintelligence.com
ARG NEXT_PUBLIC_SELLER_URL=https://seller.tijiarat.nextbridgeintelligence.com
ARG NEXT_PUBLIC_AGENT_URL=https://agent.tijiarat.nextbridgeintelligence.com
ARG NEXT_PUBLIC_ADMIN_URL=https://admin.tijiarat.nextbridgeintelligence.com
# Where listing and profile photos are served from (the API's S3_PUBLIC_BASE_URL). Used by web and seller.
ARG NEXT_PUBLIC_MEDIA_URL=https://d3u2yyapkgysw2.cloudfront.net
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY web/package.json web/
COPY seller/package.json seller/
COPY agent/package.json agent/
COPY admin/package.json admin/
RUN npm ci
COPY . .
# Declared after the install so all four images share that layer.
ARG APP
RUN test -n "$APP" && npm run build -w "$APP" && mkdir -p "$APP/public"

FROM node:22-bookworm-slim AS prod
ARG APP
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 APP=$APP
WORKDIR /app
COPY --from=build /app/${APP}/.next/standalone ./
COPY --from=build /app/${APP}/.next/static ./${APP}/.next/static
COPY --from=build /app/${APP}/public ./${APP}/public
# Next writes its data cache here; everything else stays read-only to the app user.
RUN mkdir -p ./${APP}/.next/cache && chown -R node:node ./${APP}/.next/cache
USER node
EXPOSE 3000
CMD ["sh", "-c", "exec node $APP/server.js"]
