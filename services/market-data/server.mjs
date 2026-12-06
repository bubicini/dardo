import { createServer } from "node:http";
import { INTERVALS, TROLL, asAddress } from "./wire.mjs";
import { displayCap } from "./native-usd.mjs";

const json = (res, status, data) => res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(data));
const groupKey = (mint, timeframe) => `${mint}:${timeframe}`;

export function marketServer(store, { source, status = () => ({ open: false }), watch = () => {} } = {}) {
  const groups = new Map();
  const snapshots = new Map();
  const negatives = new Map();
  const lookups = new Map();
  let viewers = 0;
  const read = (mint, timeframe, force = false) => {
    const id = groupKey(mint, timeframe);
    const cached = snapshots.get(id);
    if (!force && cached && Date.now() - cached.at <= 1200) return cached.data;
    const data = store.snapshot(mint, timeframe);
    if (data && !source?.healthy()) {
      data.state = "stale";
      if (data.readiness) {
        data.readiness.dataAvailable = false;
        data.readiness.complete24h = false;
      }
    }
    if (snapshots.size >= 96 && !snapshots.has(id)) snapshots.delete(snapshots.keys().next().value);
    snapshots.set(id, { at: Date.now(), data });
    return data;
  };

  function send(client, payload) {
    if (client.writableLength > 128_000 || client.writableNeedDrain) client.destroy();
    else client.write(payload);
  }

  function publish(mints) {
    for (const group of groups.values()) {
      if (mints && !mints.has(group.mint)) continue;
      const next = read(group.mint, group.timeframe, true);
      if (!next) continue;
      const prior = group.last;
      if (JSON.stringify(next) === JSON.stringify(prior)) continue;
      const old = prior?.candles, rows = next.candles;
      const replaceTail = old?.length && rows.length >= old.length && rows.length <= old.length + 1 &&
        rows[old.length - 1]?.time === old.at(-1)?.time &&
        old.slice(0, -1).every((row, i) => JSON.stringify(row) === JSON.stringify(rows[i]));
      const payload = replaceTail ? { ...next, candles: rows.slice(old.length - 1) } : next;
      const wire = `event: ${replaceTail ? "tail" : "snapshot"}\ndata: ${JSON.stringify(payload)}\n\n`;
      group.last = next;
      for (const client of group.clients) send(client, wire);
    }
  }

  const dirty = new Set();
  let pendingPublish, allDirty = false;
  function change(mint) {
    if (mint) {
      dirty.add(mint);
      for (const interval of Object.keys(INTERVALS)) snapshots.delete(groupKey(mint, interval));
    } else {
      allDirty = true;
      snapshots.clear();
    }
    pendingPublish ??= setTimeout(() => {
      pendingPublish = undefined;
      publish(allDirty ? undefined : dirty);
      dirty.clear();
      allDirty = false;
    }, 40).unref();
  }
  const heartbeat = setInterval(() => {
    publish();
    for (const group of groups.values()) {
      watch(group.mint);
      for (const client of group.clients) send(client, ": ping\n\n");
    }
  }, 10_000);
  heartbeat.unref();

  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "GET" || !["127.0.0.1", "::1"].includes(req.socket.remoteAddress)) return json(res, 403, { error: "denied" });
      if (!req.url || req.url.length > 256) return json(res, 400, { error: "invalid_query" });
      const url = new URL(req.url, "http://127.0.0.1");
      if (url.pathname === "/status") {
        const mint = asAddress(url.searchParams.get("mint")) ?? (url.searchParams.has("mint") ? null : TROLL);
        return mint ? json(res, 200, status(mint)) : json(res, 400, { error: "invalid_mint" });
      }
      if (url.pathname === "/catalog") {
        const q = url.searchParams.get("q") ?? "";
        if (q.length > 44) return json(res, 400, { error: "invalid_query" });
        const offset = Number(url.searchParams.get("offset") ?? 0);
        if (!Number.isSafeInteger(offset) || offset < 0) return json(res, 400, { error: "invalid_query" });
        if (url.searchParams.get("resolve") === "1" && asAddress(q) && source && !store.market(q)) {
          let pending = lookups.get(q);
          if (!pending && (negatives.get(q) ?? 0) <= Date.now()) {
            pending = source.resolve(q).then(market => {
              if (market) return;
              if (negatives.size >= 128) negatives.delete(negatives.keys().next().value);
              negatives.set(q, Date.now() + 45_000);
            }).finally(() => lookups.delete(q));
            lookups.set(q, pending);
          }
          await pending;
        }
        const markets = store.search(q, offset).map(m=>({...m,usdCap:displayCap(m,store.get("sol-usd")),indexedVolume24h:store.indexedVolume24h?.(m.mint)??null,change24hBps:store.change24hBps?.(m.mint)??null}));
        const proof = asAddress(q) && store.proof?.(q);
        return json(res, 200, { markets, nextOffset: markets.length === 128 ? offset + 128 : null,
          ...(proof && { discovery: { ...proof, reservesRecorded: Boolean(store.market(q)) } }),
          state: source?.healthy() ? "live" : "stale" });
      }
      const mint = asAddress(url.searchParams.get("mint")) ?? (url.searchParams.has("mint") ? null : TROLL);
      const timeframe = url.searchParams.get("interval") ?? "5m";
      if (!mint || !Object.hasOwn(INTERVALS, timeframe)) return json(res, 400, { error: "invalid_query" });
      if (url.pathname === "/trades") {
        const through = Number(url.searchParams.get("through") ?? Number.MAX_SAFE_INTEGER);
        if (!Number.isSafeInteger(through) || through < 0) return json(res, 400, { error: "invalid_query" });
        if (!store.market(mint)) return json(res, 404, { error: "unknown_market" });
        watch(mint);
        return json(res, 200, { mint, coverage: read(mint, timeframe)?.coverage, trades: store.trades(mint, through) });
      }
      if (url.pathname !== "/snapshot" && url.pathname !== "/stream") return json(res, 404, { error: "unknown_route" });
      const data = read(mint, timeframe);
      if (!data) return json(res, 404, { error: "unknown_market" });
      watch(mint);
      if (url.pathname === "/snapshot") return json(res, 200, data);
      if (viewers >= 256) return json(res, 429, { error: "viewer_limit" });
      const id = groupKey(mint, timeframe);
      const group = groups.get(id) ?? { mint, timeframe, clients: new Set(), last: data };
      groups.set(id, group);
      viewers++;
      group.clients.add(res);
      res.once("close", () => {
        viewers--;
        group.clients.delete(res);
        if (!group.clients.size) groups.delete(id);
      });
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no", Connection: "keep-alive" });
      send(res, `retry: 3000\nevent: snapshot\ndata: ${JSON.stringify(group.last)}\n\n`);
    } catch {
      if (!res.headersSent) json(res, 503, { error: "market_data_unavailable" });
      else res.destroy();
    }
  });
  server.on("close", () => { clearInterval(heartbeat); clearTimeout(pendingPublish); });
  return { server, change, viewers: () => viewers };
}
