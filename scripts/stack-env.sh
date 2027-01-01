# stack-env.sh — TradeSim Pro canonical stack environment.
# Loads DATABASE_URL, DIRECT_URL, JWT_SECRET, INTERNAL_API_TOKEN from .env so
# shell exports override any stale inherited environment variables without
# hardcoding credentials in version control.

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

export DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:5439/postgres?pgbouncer=true&connection_limit=20}"
export DIRECT_URL="${DIRECT_URL:-postgresql://postgres:postgres@127.0.0.1:5439/postgres?pgbouncer=true&connection_limit=20}"
export JWT_SECRET="${JWT_SECRET:-dev-jwt-secret-change-in-prod}"
export INTERNAL_API_TOKEN="${INTERNAL_API_TOKEN:-dev-internal-token}"
