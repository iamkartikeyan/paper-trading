# TradeSim Pro — Cloud Deployment Guide (Render)

This gets your **real-time data pipeline onto the cloud** so every user sees live
prices — not just your machine. The data engine runs as its own Render service
with the multi-provider resolver: **Angel One (NSE ticks) → Finnhub (US) →
Yahoo (backup poll) → sim → disk → client cache**. The resolver always picks the
freshest real source; if a provider drops, the next one takes over automatically
and quality/badge updates honestly.

**Database: everything now runs on Supabase (PostgreSQL)** — users, orders,
trades, ledger, holdings, watchlists, candles, and the engine's live price
persistence. Set up the database first: **[docs/SUPABASE-SETUP.md](./SUPABASE-SETUP.md)**,
then the env vars below (`DATABASE_URL` + `DIRECT_URL`).

---

## 1. What runs in the cloud

| Service | What it does | Port |
|---|---|---|
| **tradesim-engine** | Angel One WebSocketV2 NSE ticks (tier-1), Finnhub WS + REST (US), Yahoo polling backup, resolver, tick broadcast over socket.io, token-guarded internal API | one public port (10000) |
| **tradesim-web** | Next.js UI + REST API + auth + DB | one public port |

Both are defined in `render.yaml` (Render Blueprint — dashboard creates both
services in one click). The engine runs in **combined-port mode**
(`ENGINE_COMBINED_PORT=1`): socket.io at `/engine-ws`, `/internal/*` and
`/healthz` ride the same public port — verified working.

```
Angel One SmartAPI (NSE real-time, 176 tokens)
        ↘
         resolver  ──▶  socket.io /engine-ws  ──▶  browser (Live badge)
        ↗                            ▲
Finnhub (US) + Yahoo (backup)        │ REST fallback /api/market/*
```

---

## 2. Push to GitHub — with a FRESH history (important)

The local repo's old commits contain **dev-only** secrets (`JWT_SECRET`,
`INTERNAL_API_TOKEN`). Never push that history publicly. Create a clean
single-commit history instead:

```bash
cd /home/z/my-project
git checkout --orphan fresh-main
git add -A
git commit -m "TradeSim Pro — initial public release"
git branch -D main
git branch -m main
```

`.env` is already untracked + gitignored (verified) — your Angel One and
Finnhub keys stay local. Then:

```bash
git remote add origin https://github.com/<you>/tradesim-pro.git
git push -u origin main
```

---

## 3. Deploy on Render (Blueprint, ~10 minutes)

1. **render.com** → sign in → **New → Blueprint** → pick the repo.
2. Render reads `render.yaml` and creates **tradesim-engine** + **tradesim-web**
   (Singapore, free plan).
3. Fill the engine's env vars in the dashboard (values are in your local `.env`
   — copy them exactly):

   | Env var | Value |
   |---|---|
   | `DATABASE_URL` | **Supabase direct URL** (5432) — from [SUPABASE-SETUP.md](./SUPABASE-SETUP.md) |
   | `DIRECT_URL` | same Supabase direct URL |
   | `FINNHUB_API_KEY` | from `.env` |
   | `ANGEL_API_KEY` | from `.env` |
   | `ANGEL_CLIENT_CODE` | from `.env` |
   | `ANGEL_PIN` | from `.env` |
   | `ANGEL_TOTP_SECRET` | from `.env` (base32 secret) |
   | `JWT_SECRET` | **generate a NEW random 64-char hex** (don't reuse dev) |
   | `INTERNAL_API_TOKEN` | **generate a NEW random string** |

4. Wait for both services to go Live. The engine URL looks like
   `https://tradesim-engine-xxxx.onrender.com`.
5. **Wire the web service to the engine** — set on **tradesim-web**:
   - `DATABASE_URL` = **Supabase pooled URL** (6543, `?pgbouncer=true&connection_limit=10`)
   - `DIRECT_URL` = Supabase direct URL (5432)
   - `NEXT_PUBLIC_WS_URL` = the engine URL (with `https://`)
   - `ENGINE_INTERNAL_URL` = the same engine URL
   - `JWT_SECRET`, `INTERNAL_API_TOKEN` = the **same new values** you set on the engine
   - then **Manual Deploy → Deploy latest commit** on tradesim-web
     (`NEXT_PUBLIC_*` is baked at build time, so it needs this redeploy).
6. Same values also go to tradesim-web's `JWT_SECRET` / `INTERNAL_API_TOKEN`.

---

## 4. Verify the deployment

```bash
curl https://tradesim-engine-xxxx.onrender.com/healthz
# → {"ok":true,"service":"trading-engine",...}

curl -H "X-Internal-Token: <your NEW internal token>" \
     https://tradesim-engine-xxxx.onrender.com/internal/status | python3 -m json.tool
# → angel: {enabled:true, status:"live", tokens:176}
#   finnhub: {status:"live", wsConnected:true}
#   yahoo: {status:"ok", lastQuoteCount:~206}
```

Then open the web app: prices should show the **Live** badge with
"Real-time" labels. During NSE market hours (09:15–15:30 IST) the source of
truth is Angel One ticks; after hours Yahoo's last close serves.

> **Angel One tick note:** the WebSocket is verified live end-to-end
> (login + TOTP + subscription). Ticks stream only when the market is open —
> first real check it on the next trading day.

---

## 5. How the failover works (no babysitting needed)

- **Angel session expires daily** → the engine re-auths automatically every
  ~7.5 h and the watchdog reconnects on silence (checked every 20 s).
- **Any provider dies** → resolver falls to the next freshest real source and
  marks quality honestly; recovery is automatic, no restart.
- **Render free disk is ephemeral** (redeploy wipes `last-known.json`) → the
  engine hydrates last-known real prices from the **Supabase `MarketPrice`
  table** (flushed every 10s), Yahoo refills all ~206 quotes within one poll
  cycle, and the bundled seed snapshot keeps the UI never-empty meanwhile.
- **Free instances sleep after 15 min idle.** An open browser tab holds the
  WebSocket so the engine stays awake while anyone is using the app. To keep
  it warm 24×7, add a free cron ping (e.g. cron-job.org →
  `https://tradesim-engine-xxxx.onrender.com/healthz` every 10 min).

---

## 6. Secrets safety checklist

- [x] `.env` untracked from git + gitignored (done — `git check-ignore .env` passes)
- [x] No API keys anywhere in git history's tracked files (old history had dev-only secrets)
- [ ] Fresh single-commit history before first push (step 2)
- [ ] NEW `JWT_SECRET` + `INTERNAL_API_TOKEN` set in Render dashboard (never reuse dev values)
- [ ] Never put secret values into `render.yaml` — `sync: false` prompts you in the dashboard

---

## 7. Local development (unchanged)

```bash
bun mini-services/trading-engine/index.ts   # engine :3003 + internal :3103
bun run dev                                 # Next.js :3000 (auto-spawns engine if down)
scripts/test-angel-login.ts                 # one-shot Angel One login + tick test
```
