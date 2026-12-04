import { readFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead, sourceEngine } from "./source.mjs";
import { marketServer } from "./server.mjs";
import { seriesMillis, storeAt } from "./store.mjs";
import { TROLL } from "./wire.mjs";

const env = process.env;
const path = env.DARDO_MARKET_DB || ".dardo-data/markets.sqlite";
const port = Number(env.DARDO_MARKET_DATA_PORT || 3180);
const mode = process.argv[2] ?? "serve";
const pathToPins = env.DARDO_SOURCE_PINS;
const shadow = mode === "shadow";
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const messages = new Set(["unapproved-program-revision", "source-elf-mismatch", "source-elf-changed", "credit_budget",
  "rpc-response-too-large", "source-elf-size", "stale-compatibility-context", "invalid-deployment-slot", "invalid-account-encoding", "rpc-envelope", "mainnet-rpc-rejected", "rate_budget",
  "rpc-circuit-open", "mainnet-rpc-http-401", "mainnet-rpc-http-403", "mainnet-rpc-http-429", "mainnet-rpc-http-503",
  "mainnet-rpc-transport", "wrong-mainnet-genesis", "missing-finalized-receipt", "historical-program-revision-unverified", "history-anchor-unavailable",
  "wrong-source-program", "wrong-source-programdata", "developer-mainnet-unconfigured", "unreviewed-pool-instruction",
  "unsupported-event-layout", "unmatched-swap-event", "swap-event-missing", "noncanonical-pool",
  "swap-cpi-account-mismatch", "unsupported-swap-token-cpi", "swap-cpi-mint-mismatch", "swap-cpi-base-direction",
  "swap-cpi-quote-direction", "swap-cpi-user-quote-direction", "swap-cpi-amount-mismatch", "ambiguous-swap-cpi"]);
const note = error => console.log(JSON.stringify({
  mode, state: "degraded", reason: messages.has(error?.message) ? error.message : "native-source-unavailable",
}));

function wakeOnPool(pool, governor, wake) {
  let retry = 1000, timer, lease, socket, stopped = false;
  const id = randomUUID();
  const url = new URL("wss://mainnet.helius-rpc.com/");
  url.searchParams.set("api-key", env.HELIUS_API_KEY);
  function connect() {
    if (stopped) return;
    if (!governor.streamLease(id)) { timer = setTimeout(connect, 15_000); return; }
    socket = new WebSocket(url);
    let windowAt = Date.now(), bytes = 0;
    const timeout = setTimeout(() => socket.close(), 8000);
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "logsSubscribe", params: [{ mentions: [pool] }, { commitment: "finalized" }] }));
    });
    socket.addEventListener("message", ({ data }) => {
      const length = typeof data === "string" ? Buffer.byteLength(data) : data.size ?? 0;
      if (Date.now() - windowAt >= 60_000) { windowAt = Date.now(); bytes = 0; }
      bytes += length;
      if (!governor.streamBytes(length) || bytes > 300_000 || length > 64_000) { retry = 60_000; socket.close(); return; }
      try {
        const row = JSON.parse(data);
        if (row.id === 1) {
          if (!Number.isSafeInteger(row.result)) { retry = 60_000; socket.close(); return; }
          clearTimeout(timeout);
          retry = 1000;
          wake();
        } else if (row.method === "logsNotification") wake();
      } catch { socket.close(); }
    });
    socket.addEventListener("error", () => socket.close());
    socket.addEventListener("close", () => {
      clearTimeout(timeout);
      clearInterval(lease);
      governor.releaseStream(id);
      if (!stopped) {
        timer = setTimeout(connect, retry + Math.floor(Math.random() * 250));
        retry = Math.min(retry * 2, 60_000);
      }
    });
    lease = setInterval(() => { if (!governor.streamLease(id)) socket.close(); }, 12_000);
  }
  connect();
  return () => { stopped = true; clearTimeout(timer); clearInterval(lease); socket?.close(); };
}

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { stopping = true; });
async function main() {
  if (!["serve", "once", "fingerprint", "shadow", "reconcile"].includes(mode) || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("configuration");
  mkdirSync(dirname(path), { recursive: true });
  const governor = configuredGovernor();
  if (mode === "reconcile") {
    if (!governor || !/^\d+$/.test(process.argv[3] ?? "")) throw new Error("configuration");
    console.log(JSON.stringify({ usage: governor.reconcile(Number(process.argv[3]), Date.parse(process.argv[4])) }));
    governor.close();
    return;
  }
  if (mode === "fingerprint") {
    const rpc = mainnetRead(env.HELIUS_API_KEY, governor);
    await rpc("getGenesisHash", [], 1);
    const result = await compatibility(rpc).fingerprint();
    console.log(JSON.stringify({ result, usage: governor.status() }));
    governor.close();
    return;
  }

  const store = storeAt(shadow ? ":memory:" : path);
  const file = shadow ? env.DARDO_SOURCE_SHADOW_PINS : pathToPins;
  const rpc = env.HELIUS_API_KEY && governor && file ? mainnetRead(env.HELIUS_API_KEY, governor) : null;
  const pins = rpc ? JSON.parse(readFileSync(file, "utf8")) : null;
  let server;
  const source = rpc ? sourceEngine(rpc, store, compatibility(rpc, pins), () => server?.change()) : null;
  if (mode === "once" || shadow) {
    if (!source) throw new Error("developer-mainnet-unconfigured");
    await rpc("getGenesisHash", [], 1);
    const market = await source.resolve(TROLL);
    if (!market) throw new Error("missing-troll-migration");
    const discovery = await source.discover();
    const sync = await source.sync(TROLL);
    const result = store.snapshot(TROLL, "5m");
    console.log(JSON.stringify({ mode, market, discovery, sync, coverage: result.coverage, candles: result.candles.length,
      spot: result.spot, usage: governor.status() }));
    store.close();
    governor.close();
    return;
  }
  const watched = new Map();
  let meteredAt = -Infinity, allowance;
  let streamStop, nextSync = 0, nextWatch = 0, nextDiscovery = 0, nextHistory = 0, initialized = false;
  server = marketServer(store, {
    source, watch(mint) {
      if (mint === TROLL) return;
      const previous = watched.get(mint);
      if (watched.size >= 8 && !previous) watched.delete(watched.keys().next().value);
      watched.delete(mint);
      watched.set(mint, { observed: Date.now(), synced: previous?.synced ?? 0 });
    },
    status() {
      if (Date.now() - meteredAt >= 500) { allowance = governor?.status(); meteredAt = Date.now(); }
      const coverage = store.get(`coverage:${TROLL}`);
      return { open: Boolean(source?.healthy() && allowance?.open && !coverage?.gap &&
          coverage?.verifiedAt && Date.now() - coverage.verifiedAt <= seriesMillis), verified: Boolean(source?.healthy()),
        readers: server.viewers() };
    },
  });
  server.server.listen(port, "127.0.0.1");
  console.log(JSON.stringify({ mode, port, providerConfigured: !!source }));
  try {
    while (!stopping) {
      if (!source) { await wait(1000); continue; }
      try {
        if (!initialized) { await rpc("getGenesisHash", [], 1); initialized = true; }
        await source.verify();
        const now = Date.now();
        if (now >= nextSync) {
          nextSync = now + (streamStop ? 30_000 : 12_000);
          const market = await source.resolve(TROLL);
          if (market) {
            if (!streamStop && env.DARDO_MARKET_STREAM === "1") streamStop = wakeOnPool(market.pool, governor, () => {
              nextSync = Math.min(nextSync, Date.now() + 1500);
            });
            const result = await source.sync(TROLL);
            if (!result.caughtUp) nextSync = Math.min(nextSync, Date.now() + 2500);
          }
        }
        if (watched.size && now >= nextWatch) {
          for (const [mint, view] of watched) if (now - view.observed > 120_000) watched.delete(mint);
          const next = [...watched].sort(([, a], [, b]) => a.synced - b.synced)[0];
          if (next && now - next[1].synced >= 25_000) {
            const [mint, view] = next;
            nextWatch = now + 15_000;
            view.synced = now;
            await source.sync(mint);
          }
        }
        if (now >= nextDiscovery) {
          nextDiscovery = now + 60_000;
          await source.discover();
        }
        if (now >= nextHistory) {
          nextHistory = now + 90_000;
          await source.backfill(TROLL);
        }
      } catch (error) {
        note(error);
        server.change();
        await wait(5000);
      }
      await wait(1000);
    }
  } finally {
    streamStop?.();
    server.server.closeAllConnections();
    server.server.close();
  }
}

main().catch(error => { note(error); process.exitCode = 1; });
