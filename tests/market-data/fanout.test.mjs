import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { get } from "node:http";
import { TROLL } from "../../services/market-data/wire.mjs";
import { marketServer } from "../../services/market-data/server.mjs";
import { storeAt } from "../../services/market-data/store.mjs";

const quantiles = values => {
  const rows = [...values].sort((a, b) => a - b);
  const value = p => Math.round(rows[Math.ceil(rows.length * p) - 1] * 100) / 100;
  return { p50: value(0.5), p95: value(0.95) };
};

function viewer(url) {
  const events = [], listeners = [];
  let response, pending = "";
  const req = get(url, { agent: false }, res => {
    response = res;
    res.on("error", () => {});
    assert.equal(res.statusCode, 200);
    res.setEncoding("utf8").on("data", chunk => {
      pending += chunk;
      for (let delimiter = pending.indexOf("\n\n"); delimiter >= 0; delimiter = pending.indexOf("\n\n")) {
        const event = pending.slice(0, delimiter);
        pending = pending.slice(delimiter + 2);
        if (!event.includes("data: ")) continue;
        const payload = { event, at: performance.now() };
        if (listeners.length) listeners.shift()(payload);
        else events.push(payload);
      }
    });
  });
  req.on("error", () => {});
  return {
    next: () => events.length ? Promise.resolve(events.shift()) : new Promise(resolve => listeners.push(resolve)),
    close() { response?.destroy(); req.destroy(); },
  };
}

for (const count of [100, 250]) test(`${count} viewers share cached reads and one finalized update`, { timeout: 12_000 }, async t => {
  const store = storeAt(":memory:");
  store.register({ mint: TROLL, symbol: "TROLL", name: "Troll", pool: "test-pool" });
  const second = "7LSsEoJGhLeZzGvDofTdNg7M3JttxQqGWNLo6vWMpump";
  const mints = count === 250 ? [TROLL, second] : [TROLL];
  if (mints.length === 2) store.register({ mint: second, symbol: "OTHER", name: "Other", pool: "second-pool" });
  const now = Math.floor(Date.now() / 1000);
  const coverage = { since: now - 120, through: now, gap: false, verifiedAt: Date.now() };
  const swap = { signature: "one", slot: 100, order: 0, outer: 0, inner: 0, price: "1000000000000", base: "1000000", quote: "1000", time: now, side: "buy" };
  const priceFor = mint => mint === TROLL ? swap.price : "2200000000000";
  for (const mint of mints) store.apply(mint, [{ ...swap, price: priceFor(mint) }], coverage, { head: "one" });
  let computations = 0, providerReads = 0;
  const pool = marketServer({ ...store, snapshot(...args) { computations++; return store.snapshot(...args); } }, {
    source: { healthy: () => true, resolve: () => { providerReads++; } },
  });
  pool.server.listen(0, "127.0.0.1");
  await once(pool.server, "listening");
  const uri = `http://127.0.0.1:${pool.server.address().port}`;
  const mintFor = index => mints[index % mints.length];
  const viewers = Array.from({ length: count }, (_, index) => viewer(`${uri}/stream?mint=${mintFor(index)}`));
  t.after(() => { for (const client of viewers) client.close(); pool.server.closeAllConnections(); pool.server.close(); store.close(); });
  const memoryStart = process.memoryUsage().heapUsed;
  const starts = await Promise.all(viewers.map(client => client.next()));
  assert.equal(pool.viewers(), count);
  assert.equal(computations, mints.length);
  assert.ok(starts.every((row, i) => row.event.includes("event: snapshot") &&
    row.event.includes(`"mint":"${mintFor(i)}"`) && row.event.includes(`"price":"${priceFor(mintFor(i))}"`)));
  const timings = [];
  for (let index = 0; index < 40; index++) {
    const start = performance.now();
    const response = await fetch(`${uri}/snapshot`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).candles.length, 1);
    timings.push(performance.now() - start);
  }
  assert.ok(computations <= mints.length + 1);
  const begin = performance.now();
  for (const mint of mints) {
    store.apply(mint, [{ ...swap, signature: "two", slot: 101, price: priceFor(mint) }], coverage, { head: "two" });
    pool.change(mint);
  }
  const updates = await Promise.all(viewers.map(client => client.next()));
  assert.ok(updates.every((row, i) => row.event.includes("event: tail") && row.event.includes('"trades":2') &&
    row.event.includes(`"mint":"${mintFor(i)}"`) && row.event.includes(`"price":"${priceFor(mintFor(i))}"`)));
  assert.ok(computations <= mints.length * 2 + 1);
  assert.equal(providerReads, 0);
  const cachedMs = quantiles(timings);
  const eventToClientMs = quantiles(updates.map(row => row.at - begin));
  const heapDelta = process.memoryUsage().heapUsed - memoryStart;
  assert.ok(heapDelta < 40 * 1024 * 1024);
  assert.ok(cachedMs.p95 < 250 && eventToClientMs.p95 < 1000);
  t.diagnostic(JSON.stringify({ count, cachedMs, eventToClientMs, heapDelta, providerReads, computations }));
});
