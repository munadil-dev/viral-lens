FROM oven/bun:1.4.5

WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN bun install --frozen-lockfile --filter web

COPY apps/web apps/web

WORKDIR /app/apps/web

ARG API_URL
ENV API_URL=$API_URL
ENV NEXT_TELEMETRY_DISABLED=1

RUN bun run build && chown -R bun:bun /app

USER bun

EXPOSE 3000

CMD ["bun", "run", "start"]
