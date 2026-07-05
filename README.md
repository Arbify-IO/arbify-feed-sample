# arbify-feed-sample

A tiny reference consumer for the **[Arbify](https://app.arbify.io) live opportunities feed**:
it connects to the WebSocket feed with your API key and prints each opportunity snapshot to the
console. Nothing else — no trading, no storage, no UI. Copy it as a starting point for your own
consumer.

```
[14:32:01] connected — waiting for opportunities…
[14:32:01] 2 opportunities (1 stale hidden)
  BEAT  bybit → gateio_futures  +0.42%  net +0.22%  size $1,240  live
  WEN   mexc → bybit            +0.31%  net +0.11%  size $300    ⚠ below-min
[14:32:04] no tradeable opportunities
```

## Quick start

Requires Node.js ≥ 18.

```bash
git clone https://github.com/Arbify-IO/arbify-feed-sample.git
cd arbify-feed-sample
cp .env.example .env    # then paste your API key into .env
npm install
npm start
```

Run it from the repo root — `.env` is read from the current directory (a plain
`ARBIFY_API_KEY=… node index.js` works from anywhere).

## Getting an API key

Mint one at **<https://app.arbify.io/apikeys.html>**.

Feed keys are **feed-only / read-only**: they can stream opportunities but cannot trade, touch
your configuration, or mint other keys. They're still secrets — keep them in `.env` (which is
gitignored) or the environment, and **never commit a key** to a repository.

## How the feed works

- **URL:** `wss://app.arbify.io/ws/opportunities?key=<API_KEY>` — the key goes in the `?key=`
  query parameter (browser WebSockets can't set custom headers; from Node an
  `Authorization: Bearer <key>` header also works).
- On connect the server sends an immediate JSON snapshot, then a fresh snapshot **every
  3 seconds**. Each message is a **JSON array** of opportunity objects — a full snapshot, not
  deltas.
- An **empty array `[]` is normal and common** — it means nothing is tradeable right now. This
  sample throttles the empty-state line so an idle feed doesn't spam your terminal.

### Environment variables

| Variable         | Required | Default                                  | Purpose            |
| ---------------- | -------- | ---------------------------------------- | ------------------ |
| `ARBIFY_API_KEY` | yes      | —                                        | your feed key      |
| `ARBIFY_WS_URL`  | no       | `wss://app.arbify.io/ws/opportunities`   | feed URL override  |

## Opportunity fields

| Field | Meaning |
| ----- | ------- |
| `coin` | ticker, e.g. `BEAT` |
| `source_exchange` / `target_exchange` | where to buy / where to sell |
| `current_spread` | % gross spread, top-of-book bid/ask |
| `net_edge_pct` | % edge after ~round-trip fees (can be negative) |
| `net_profit_after_fees` | USDT profit at the suggested size (can be negative) |
| `top_fillable_usdt` | fillable notional at top of book |
| `suggested_amount_usdt` | profitable + fillable size to trade (capped by position limit) |
| `price_source` / `price_target` | current prices on each side |
| `persistent_seconds` | how long this has continuously been an opportunity |
| `recurrence_count` | times this coin has recurred net-positive |

**Risk / liveness flags** — these matter; the sample surfaces them as warning tags. Flag fields
may be absent — treat missing as falsy.

| Flag | Meaning |
| ---- | ------- |
| `stale` | top-of-book frozen (quote shown but not trading) — **skip if true**; this sample hides stale rows and counts them in the header |
| `source_age_sec` / `target_age_sec` | age of each side's quote |
| `trap_class` | `""` \| `"thin-mirage"` \| `"frozen-play"` \| `"check"` |
| `below_min_size` / `min_order_usdt` | suggested size is under the exchange minimum |
| `duplicate_ticker` | same ticker may be a different asset on each exchange |
| `non_convergent` | prices historically don't converge |
| `contract_mismatch` / `contract_note` | contract specs differ between exchanges |
| `delist_risk` / `delist_note` | one side may be delisting |

## Behavior notes

- Missing/empty `ARBIFY_API_KEY` → clear error, exit non-zero.
- Rejected key (HTTP 401/403 on handshake) → clear error, exit non-zero.
- Dropped connection → automatic reconnect with capped exponential backoff (1s → 30s).
- Ctrl-C → clean shutdown.

## Disclaimer

This sample only **prints** signals. It places no trades, holds no exchange keys, and stores
nothing. The feed is informational; opportunities can vanish, invert, or be untradeable in
practice. Any trading you build on top of it is **your own decision and your own risk**.

## License

[MIT](LICENSE)
