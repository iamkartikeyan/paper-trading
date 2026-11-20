# ── TradeSim Pro — trading engine service (socket.io + ingest + matching) ───
FROM oven/bun:1 AS runner
WORKDIR /engine

# the engine imports shared code from the repo root (src/lib, packages) —
# copy the whole source and run with bun (no bundling needed)
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY src ./src
COPY packages ./packages
COPY prisma ./prisma
COPY mini-services/trading-engine ./mini-services/trading-engine

WORKDIR /engine/mini-services/trading-engine
CMD ["bun", "index.ts"]
