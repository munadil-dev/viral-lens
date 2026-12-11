FROM oven/bun:1.4.5

WORKDIR /app

COPY package.json bun.lock tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN bun install --frozen-lockfile --production --filter api

COPY apps/api/src apps/api/src

WORKDIR /app/apps/api

RUN bun src/scripts/download-model.ts && bun src/scripts/check-embeddings.ts && chown -R bun:bun /app

USER bun

ENV NODE_ENV=production
ENV PORT=7860
EXPOSE 7860

CMD ["bun", "run", "start"]
