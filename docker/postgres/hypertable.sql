-- TradeSim Pro — TimescaleDB hypertable migration
-- Run AFTER `prisma migrate deploy` on PostgreSQL:
--   psql "$DATABASE_URL" -f docker/postgres/hypertable.sql

-- ohlcv_data → time-series hypertable (chunked by timestamp, fast 1Y range scans)
-- Requires the table to exist (created by Prisma) and rows to be empty or
-- timestamps already clustered; run before first data insert.
SELECT create_hypertable('"OhlcvData"', 'timestamp', if_not_exists => TRUE, migrate_data => TRUE);

-- Portfolio snapshots benefit from time chunking too
SELECT create_hypertable('"PortfolioSnapshot"', 'timestamp', if_not_exists => TRUE, migrate_data => TRUE);

-- Compression: candles older than 14 days are compressed automatically
ALTER TABLE "OhlcvData" SET (timescaledb.compress,
  timescaledb.compress_segmentby = 'symbol, timeframe',
  timescaledb.compress_orderby = 'timestamp');
SELECT add_compression_policy('"OhlcvData"', INTERVAL '14 days', if_not_exists => TRUE);

-- Retention: keep candles and snapshots for 2 years / 1 year respectively
SELECT add_retention_policy('"OhlcvData"', INTERVAL '730 days', if_not_exists => TRUE);
SELECT add_retention_policy('"PortfolioSnapshot"', INTERVAL '365 days', if_not_exists => TRUE);
