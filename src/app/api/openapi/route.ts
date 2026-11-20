import { NextRequest, NextResponse } from 'next/server'

/**
 * GET /api/openapi — OpenAPI 3.1 spec for the TradeSim Pro REST API.
 * Rendered in-app via the API Docs view (Swagger UI).
 */
export async function GET(req: NextRequest) {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'TradeSim Pro API',
      version: '1.0.0',
      description:
        'Paper trading platform — real market data, virtual money. All money values are exact decimals. Market-data endpoints are served from the live engine cache / OHLCV store, never a synchronous upstream provider call (except the documented candle cache-miss fetch-store-serve).',
    },
    servers: [{ url: new URL(req.url).origin }],
    tags: [
      { name: 'Auth' }, { name: 'Portfolio' }, { name: 'Orders' }, { name: 'Trades' },
      { name: 'Watchlists' }, { name: 'Market' }, { name: 'Leaderboard' }, { name: 'Alerts' }, { name: 'Admin' },
    ],
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } } } },
        Order: {
          type: 'object',
          properties: {
            id: { type: 'string' }, symbol: { type: 'string' }, side: { type: 'string', enum: ['BUY', 'SELL'] },
            type: { type: 'string', enum: ['MARKET', 'LIMIT', 'SL', 'SL_M'] }, quantity: { type: 'integer' },
            filledQuantity: { type: 'integer' }, price: { type: 'string', nullable: true },
            triggerPrice: { type: 'string', nullable: true },
            status: { type: 'string', enum: ['PENDING', 'QUEUED', 'OPEN', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED'] },
            avgFillPrice: { type: 'string', nullable: true }, totalCharges: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        QuoteTick: {
          type: 'object',
          properties: {
            symbol: { type: 'string' }, ltp: { type: 'number' }, change: { type: 'number' }, changePct: { type: 'number' },
            prevClose: { type: 'number' }, open: { type: 'number' }, dayHigh: { type: 'number' }, dayLow: { type: 'number' },
            volume: { type: 'number' }, ts: { type: 'integer', description: 'provider timestamp (ms)' },
            receivedAt: { type: 'integer', description: 'server receive time (ms)' }, source: { type: 'string' },
          },
        },
      },
    },
    paths: {
      '/api/auth/signup': {
        post: {
          tags: ['Auth'], summary: 'Create account (allocates ₹10,00,000 virtual cash)',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'email', 'password'], properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string', minLength: 8 } } } } } },
          responses: { '201': { description: 'Created' }, '409': { description: 'Email taken', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
        },
      },
      '/api/auth/login': { post: { tags: ['Auth'], summary: 'Login (verified accounts only)', responses: { '200': { description: 'Tokens' }, '401': { description: 'Invalid credentials' }, '403': { description: 'Email not verified' } } } },
      '/api/auth/refresh': { post: { tags: ['Auth'], summary: 'Rotate refresh token', responses: { '200': { description: 'New token pair' } } } },
      '/api/auth/logout': { post: { tags: ['Auth'], summary: 'Revoke refresh token', responses: { '200': { description: 'OK' } } } },
      '/api/auth/me': { get: { tags: ['Auth'], security: [{ bearerAuth: [] }], summary: 'Current user + portfolios', responses: { '200': { description: 'OK' } } } },
      '/api/auth/verify-email': { get: { tags: ['Auth'], summary: 'Verify email with token', parameters: [{ name: 'token', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Verified' } } } },
      '/api/auth/resend-verification': { post: { tags: ['Auth'], summary: 'Resend verification email', responses: { '200': { description: 'OK' } } } },
      '/api/auth/forgot-password': { post: { tags: ['Auth'], summary: 'Request password reset link', responses: { '200': { description: 'OK (never reveals account existence)' } } } },
      '/api/auth/reset-password': { post: { tags: ['Auth'], summary: 'Reset password with token', responses: { '200': { description: 'OK' } } } },
      '/api/auth/google/start': { get: { tags: ['Auth'], summary: 'Start Google OAuth (env-gated)', responses: { '307': { description: 'Redirect to Google' }, '501': { description: 'Not configured' } } } },
      '/api/portfolio': { get: { tags: ['Portfolio'], security: [{ bearerAuth: [] }], summary: 'Live portfolio summary (valuation, P&L, market phase, data quality)', responses: { '200': { description: 'OK' } } } },
      '/api/portfolio/holdings': { get: { tags: ['Portfolio'], security: [{ bearerAuth: [] }], summary: 'Holdings with live LTP and P&L', responses: { '200': { description: 'OK' } } } },
      '/api/portfolio/ledger': { get: { tags: ['Portfolio'], security: [{ bearerAuth: [] }], summary: 'Double-entry ledger (paginated)', parameters: [{ name: 'type', in: 'query', schema: { type: 'string', enum: ['CASH_DEBIT', 'CASH_CREDIT', 'HOLDING_BUY', 'HOLDING_SELL', 'CHARGE'] } }, { name: 'page', in: 'query', schema: { type: 'integer' } }], responses: { '200': { description: 'OK' } } } },
      '/api/portfolio/snapshots': { get: { tags: ['Portfolio'], security: [{ bearerAuth: [] }], summary: 'Equity curve snapshots (5-min cadence, 365-day retention)', parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', default: 30 } }], responses: { '200': { description: 'OK' } } } },
      '/api/orders': {
        get: {
          tags: ['Orders'], security: [{ bearerAuth: [] }], summary: 'List orders (filterable)',
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string' }, description: 'comma-separated statuses' },
            { name: 'side', in: 'query', schema: { type: 'string', enum: ['BUY', 'SELL'] } },
            { name: 'type', in: 'query', schema: { type: 'string', enum: ['MARKET', 'LIMIT', 'SL', 'SL_M'] } },
            { name: 'symbol', in: 'query', schema: { type: 'string' } },
            { name: 'page', in: 'query', schema: { type: 'integer' } },
          ],
          responses: { '200': { description: 'OK' } },
        },
        post: {
          tags: ['Orders'], security: [{ bearerAuth: [] }],
          summary: 'Place order (Idempotency-Key header REQUIRED)',
          parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object', required: ['symbol', 'side', 'type', 'quantity'],
                  properties: {
                    symbol: { type: 'string', example: 'RELIANCE.NS' },
                    side: { type: 'string', enum: ['BUY', 'SELL'] },
                    type: { type: 'string', enum: ['MARKET', 'LIMIT', 'SL', 'SL_M'] },
                    quantity: { type: 'integer', minimum: 1 },
                    price: { type: 'number', description: 'limit price (LIMIT/SL)' },
                    triggerPrice: { type: 'number', description: 'stop trigger (SL/SL-M)' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Order placed (MARKET orders return fills)' }, '422': { description: 'Validation failed (insufficient funds/holdings, stale price…)' } },
        },
      },
      '/api/orders/{id}': { get: { tags: ['Orders'], security: [{ bearerAuth: [] }], summary: 'Order detail with fill history', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } } },
      '/api/orders/{id}/cancel': { post: { tags: ['Orders'], security: [{ bearerAuth: [] }], summary: 'Cancel open order', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Cancelled' }, '409': { description: 'Not cancellable' } } } },
      '/api/trades': { get: { tags: ['Trades'], security: [{ bearerAuth: [] }], summary: 'Tradebook (every executed fill)', responses: { '200': { description: 'OK' } } } },
      '/api/watchlists': {
        get: { tags: ['Watchlists'], security: [{ bearerAuth: [] }], summary: 'All watchlists with live ticks', responses: { '200': { description: 'OK' } } },
        post: { tags: ['Watchlists'], security: [{ bearerAuth: [] }], summary: 'Create watchlist', responses: { '201': { description: 'Created' } } },
      },
      '/api/watchlists/{id}': {
        get: { tags: ['Watchlists'], security: [{ bearerAuth: [] }], summary: 'Watchlist detail', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } },
        patch: { tags: ['Watchlists'], security: [{ bearerAuth: [] }], summary: 'Rename watchlist', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } },
        delete: { tags: ['Watchlists'], security: [{ bearerAuth: [] }], summary: 'Delete watchlist', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } },
      },
      '/api/watchlists/{id}/items': {
        post: { tags: ['Watchlists'], security: [{ bearerAuth: [] }], summary: 'Add symbol', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '201': { description: 'Added' } } },
        patch: { tags: ['Watchlists'], security: [{ bearerAuth: [] }], summary: 'Reorder symbols (drag-and-drop)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } },
      },
      '/api/watchlists/{id}/items/{symbol}': { delete: { tags: ['Watchlists'], security: [{ bearerAuth: [] }], summary: 'Remove symbol', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'symbol', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } } },
      '/api/market/quote/{symbol}': { get: { tags: ['Market'], summary: 'Live quote (engine cache, provenance-stamped)', parameters: [{ name: 'symbol', in: 'path', required: true, schema: { type: 'string', example: 'RELIANCE.NS' } }], responses: { '200': { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/QuoteTick' } } } }, '503': { description: 'Engine unavailable' } } } },
      '/api/market/candles/{symbol}': {
        get: {
          tags: ['Market'], summary: 'Historical OHLCV (fetch-store-serve on miss)',
          parameters: [
            { name: 'symbol', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'timeframe', in: 'query', schema: { type: 'string', enum: ['1m', '5m', '15m', '30m', '1H', '1D', '1W', '1M'], default: '1D' } },
          ],
          responses: { '200': { description: 'Candles from the OHLCV store' }, '502': { description: 'Provider unreachable' } },
        },
      },
      '/api/market/search': { get: { tags: ['Market'], summary: 'Symbol search (real provider)', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } } },
      '/api/market/indices': { get: { tags: ['Market'], summary: 'NIFTY 50 · SENSEX · BANK NIFTY live', responses: { '200': { description: 'OK' } } } },
      '/api/market/gainers-losers': { get: { tags: ['Market'], summary: 'Top movers from live universe quotes', responses: { '200': { description: 'OK' } } } },
      '/api/market/news': { get: { tags: ['Market'], summary: 'Real financial headlines (5-min cache)', responses: { '200': { description: 'OK' } } } },
      '/api/market/status': { get: { tags: ['Market'], summary: 'Market phase (IST) + engine data quality', responses: { '200': { description: 'OK' } } } },
      '/api/leaderboard': { get: { tags: ['Leaderboard'], security: [{ bearerAuth: [] }], summary: 'Ranked by real return %', parameters: [{ name: 'period', in: 'query', schema: { type: 'string', enum: ['weekly', 'monthly', 'all'], default: 'all' } }], responses: { '200': { description: 'OK' } } } },
      '/api/alerts': {
        get: { tags: ['Alerts'], security: [{ bearerAuth: [] }], summary: 'List price alerts', responses: { '200': { description: 'OK' } } },
        post: { tags: ['Alerts'], security: [{ bearerAuth: [] }], summary: 'Create price alert (fires in-app + email)', responses: { '201': { description: 'Created' } } },
      },
      '/api/alerts/{id}': { delete: { tags: ['Alerts'], security: [{ bearerAuth: [] }], summary: 'Delete alert', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'OK' } } } },
      '/api/admin/users': { get: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'All users & portfolios (read-only)', responses: { '200': { description: 'OK' }, '403': { description: 'Admin only' } } } },
      '/api/admin/health': { get: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'System health (provider, engine, WS, data volumes)', responses: { '200': { description: 'OK' } } } },
      '/api/admin/backfill': { post: { tags: ['Admin'], security: [{ bearerAuth: [] }], summary: 'Trigger historical backfill (symbol optional = all)', responses: { '200': { description: 'Backfill result' } } } },
    },
  }
  return NextResponse.json(spec)
}
