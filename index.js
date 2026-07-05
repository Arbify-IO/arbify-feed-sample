// arbify-feed-sample — reference consumer for the Arbify opportunities feed.
// Connects to the live WebSocket feed and prints each opportunity snapshot.
// No trading, no storage — see README.md.

import { readFileSync } from "node:fs";
import process from "node:process";
import WebSocket from "ws";

// Load .env if present (KEY=value lines; real env vars win). Keeps the sample
// zero-config on Node 18 without pulling in dotenv.
try {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
} catch {
  // no .env — fine, the key may come from the environment directly
}

const API_KEY = process.env.ARBIFY_API_KEY;
if (!API_KEY) {
  console.error("Set ARBIFY_API_KEY (mint one at https://app.arbify.io/apikeys.html)");
  process.exit(1);
}

const WS_URL = process.env.ARBIFY_WS_URL || "wss://app.arbify.io/ws/opportunities";

const BACKOFF_MIN_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
const EMPTY_LOG_INTERVAL_MS = 60_000;

let backoffMs = BACKOFF_MIN_MS;
let reconnectTimer = null;
let shuttingDown = false;
let lastSnapshotEmpty = false;
let lastEmptyLogAt = 0;
let ws;

const ts = () => new Date().toTimeString().slice(0, 8);

const pct = (n) => `${n >= 0 ? "+" : ""}${Number(n).toFixed(2)}%`;
const usd = (n) => `$${Math.round(Number(n)).toLocaleString("en-US")}`;

// Missing flags are treated as falsy per the feed contract.
function tagsFor(o) {
  const tags = [];
  if (o.trap_class) tags.push(`⚠ ${o.trap_class}`);
  if (o.below_min_size) tags.push("⚠ below-min");
  if (o.duplicate_ticker) tags.push("⚠ dup-ticker");
  if (o.non_convergent) tags.push("⚠ non-convergent");
  if (o.contract_mismatch) tags.push("⚠ contract-mismatch");
  if (o.delist_risk) tags.push("⚠ delist-risk");
  return tags.length ? tags.join("  ") : "live";
}

function printSnapshot(opps) {
  const live = opps.filter((o) => !o.stale);
  const staleCount = opps.length - live.length;
  const staleNote = staleCount ? ` (${staleCount} stale hidden)` : "";

  if (live.length === 0) {
    // Throttle the empty state: log when it first goes empty, then at most
    // once a minute while it stays empty.
    const now = Date.now();
    if (lastSnapshotEmpty && now - lastEmptyLogAt < EMPTY_LOG_INTERVAL_MS) return;
    lastSnapshotEmpty = true;
    lastEmptyLogAt = now;
    console.log(`[${ts()}] no tradeable opportunities${staleNote}`);
    return;
  }
  lastSnapshotEmpty = false;

  const plural = live.length === 1 ? "opportunity" : "opportunities";
  console.log(`[${ts()}] ${live.length} ${plural}${staleNote}`);

  const coinW = Math.max(4, ...live.map((o) => String(o.coin).length));
  const routeW = Math.max(...live.map((o) => `${o.source_exchange} → ${o.target_exchange}`.length));

  for (const o of live) {
    const route = `${o.source_exchange} → ${o.target_exchange}`;
    console.log(
      `  ${String(o.coin).padEnd(coinW)}  ${route.padEnd(routeW)}  ` +
        `${pct(o.current_spread)}  net ${pct(o.net_edge_pct)}  ` +
        `size ${usd(o.suggested_amount_usdt)}  ${tagsFor(o)}`
    );
  }
}

// Single-flight: 'error' + 'close' (or 'unexpected-response' + 'close') can
// both fire for one failed connection — only one reconnect may be pending.
function scheduleReconnect(why) {
  if (shuttingDown || reconnectTimer) return;
  console.log(`[${ts()}] ${why} — reconnecting in ${backoffMs / 1000}s`);
  reconnectTimer = setTimeout(connect, backoffMs);
  backoffMs = Math.min(backoffMs * 2, BACKOFF_MAX_MS);
}

function connect() {
  reconnectTimer = null;
  ws = new WebSocket(`${WS_URL}?key=${encodeURIComponent(API_KEY)}`);

  ws.on("open", () => {
    console.log(`[${ts()}] connected — waiting for opportunities…`);
  });

  ws.on("message", (data) => {
    // Reset backoff only once data flows, so a connect-then-instant-drop
    // loop still backs off instead of hammering the server every second.
    backoffMs = BACKOFF_MIN_MS;
    let opps;
    try {
      opps = JSON.parse(data);
    } catch {
      console.error(`[${ts()}] ignoring non-JSON message`);
      return;
    }
    if (Array.isArray(opps)) printSnapshot(opps);
    else console.error(`[${ts()}] unexpected message from server: ${data}`);
  });

  // A rejected handshake (bad key) is fatal — don't retry forever.
  // With this listener registered, ws leaves the request to us: drain the
  // response so its socket is released.
  ws.on("unexpected-response", (_req, res) => {
    if (res.statusCode === 401 || res.statusCode === 403) {
      console.error(
        `[${ts()}] rejected (HTTP ${res.statusCode}) — check ARBIFY_API_KEY ` +
          "(mint one at https://app.arbify.io/apikeys.html)"
      );
      process.exit(1);
    }
    res.resume();
    scheduleReconnect(`unexpected response (HTTP ${res.statusCode})`);
  });

  ws.on("error", (err) => {
    // 'close' fires after 'error', which handles the reconnect.
    console.error(`[${ts()}] socket error: ${err.message}`);
  });

  ws.on("close", (code) => {
    scheduleReconnect(`connection closed (code ${code})`);
  });
}

process.on("SIGINT", () => {
  shuttingDown = true;
  console.log(`\n[${ts()}] shutting down`);
  try {
    ws?.close();
  } catch {}
  process.exit(0);
});

connect();
