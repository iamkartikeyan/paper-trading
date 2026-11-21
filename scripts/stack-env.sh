# stack-env.sh — TradeSim Pro canonical stack environment.
#
# WHY THIS FILE EXISTS (read before removing!):
# The sandbox platform injects a stale `DATABASE_URL=file:…` into every
# shell. Shell env ALWAYS wins over .env, so with the postgresql schema
# every Prisma route crashed with 500 ("URL must start with postgresql://").
# The ONLY reliable defense is to explicitly export the real values before
# starting any stack process (web, engine, pglite, prisma CLI).
#
# Every entry point (start-stack.sh, keep-web-alive.sh, cron revival) MUST:
#   source /home/z/my-project/scripts/stack-env.sh
#
# The same values are mirrored in .env for non-shell consumers, but this
# file is the source of truth because it beats the injected env.

export DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:5439/postgres?pgbouncer=true&connection_limit=20'
export DIRECT_URL='postgresql://postgres:postgres@127.0.0.1:5439/postgres?pgbouncer=true&connection_limit=20'
export JWT_SECRET='396d57753a9e331ad5e49fba008e465b86ed597d9ab8c2b3287cca5c53398253'
export INTERNAL_API_TOKEN='tsim_internal_7k2m9x4q'
# NOTE: deliberately NO NODE_ENV here. `next build` with NODE_ENV=development
# poisons the prerender worker ("useContext of null" on /_global-error) — a
# silent build killer. next dev sets development on its own.
