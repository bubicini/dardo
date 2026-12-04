import { DatabaseSync } from "node:sqlite";

const limits = { rpc: 40, send: 4, scan: 20, enhanced: 8 };
const cycleDefault = { start: Date.parse("2026-12-03T06:00:00Z"), end: Date.parse("2027-01-03T06:00:00Z"), baseline: 48_758, ceiling: 10_000_000 };
const minute = 60_000;
const day = 1440 * minute;
const criticalReserve = 100_000;

function charge(method, params) {
  if (method === "getProgramAccounts") return ["scan", 10];
  if (method === "sendTransaction") return ["send", 1];
  if (method === "getTransactionsForAddress") {
    return ["enhanced", 10 * Math.max(1, Math.ceil((params?.[1]?.limit ?? 100) / 100))];
  }
  if (["getAsset", "getAssetsByOwner", "searchAssets", "getEnhancedTransactions"].includes(method)) return ["enhanced", 10];
  return ["rpc", 1];
}

export function governorAt(path, cycle = cycleDefault, clock = Date.now) {
  if (!Object.values(cycle).every(Number.isSafeInteger) || cycle.start >= cycle.end || cycle.baseline < 0 ||
      cycle.ceiling > 10_000_000 || cycle.ceiling <= cycle.baseline) throw new Error("Invalid Helius cycle baseline");
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=250; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS billing (start INTEGER PRIMARY KEY, ends INTEGER, ceiling INTEGER, baseline INTEGER, created INTEGER);
    CREATE TABLE IF NOT EXISTS usage (cycle INTEGER, minute INTEGER, priority INTEGER, calls INTEGER, credits INTEGER, bytes INTEGER,
      PRIMARY KEY(cycle,minute,priority));
    CREATE TABLE IF NOT EXISTS requests (at INTEGER, category TEXT);
    CREATE INDEX IF NOT EXISTS requests_time ON requests(at);
    CREATE TABLE IF NOT EXISTS streaming (id TEXT PRIMARY KEY, expires INTEGER, subscriptions INTEGER);`);
  const baseline = db.prepare("SELECT * FROM billing WHERE start=?");
  db.prepare("INSERT OR IGNORE INTO billing VALUES(?,?,?,?,?)").run(cycle.start, cycle.end, cycle.ceiling, cycle.baseline, clock());
  const current = baseline.get(cycle.start);
  if (current.ends !== cycle.end || current.ceiling !== cycle.ceiling || current.baseline !== cycle.baseline)
    throw new Error("Shared Helius cycle configuration mismatch");
  const usage = db.prepare(`SELECT coalesce(sum(credits),0) AS credits, coalesce(sum(calls),0) AS calls,
    coalesce(sum(bytes),0) AS bytes,
    coalesce(sum(CASE WHEN minute>=? THEN credits ELSE 0 END),0) AS recent,
    coalesce(sum(CASE WHEN minute>=? AND priority<=1 THEN credits ELSE 0 END),0) AS critical
    FROM usage WHERE cycle=?`);
  const add = db.prepare(`INSERT INTO usage VALUES(?,?,?,?,?,?) ON CONFLICT(cycle,minute,priority)
    DO UPDATE SET calls=calls+excluded.calls, credits=credits+excluded.credits, bytes=bytes+excluded.bytes`);
  const expire = db.prepare("DELETE FROM requests WHERE at<=?");
  const counts = db.prepare("SELECT category, count(*) AS n FROM requests GROUP BY category");
  const reserve = db.prepare("INSERT INTO requests VALUES(?,?)");
  const deleteSockets = db.prepare("DELETE FROM streaming WHERE expires<=?");
  const setSocket = db.prepare("INSERT OR REPLACE INTO streaming VALUES(?,?,?)");
  const sockets = db.prepare("SELECT count(*) AS connections, coalesce(sum(subscriptions),0) AS subscriptions FROM streaming");

  function stats(now) {
    const start = Math.floor((now - day) / minute) * minute;
    const meters = usage.get(start, start, cycle.start);
    const remaining = Math.max(0, cycle.ceiling - cycle.baseline - meters.credits);
    const elapsed = Math.min(day, Math.max(0, now - current.created));
    const forecast = elapsed >= 3_600_000 ? Math.ceil(meters.recent / elapsed * Math.max(0, cycle.end - now)) : null;
    const criticalProjection = elapsed >= 3_600_000 ? Math.ceil(meters.critical / elapsed * Math.min(day, Math.max(0, cycle.end - now))) : 0;
    const active = now >= cycle.start && now < cycle.end;
    return { ...meters, remaining, forecast, active, open: active && remaining > criticalReserve + criticalProjection,
      ...sockets.get() };
  }

  function atomic(action) {
    db.exec("BEGIN IMMEDIATE");
    try { const result = action(); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  }

  return {
    take(method, params, priority = 1) {
      const now = clock();
      return atomic(() => {
        const [kind, credits] = charge(method, params);
        const report = stats(now);
        if (!report.active || report.remaining < credits || (priority >= 2 &&
            (!report.open || (priority >= 3 && report.forecast !== null && report.forecast >= report.remaining)))) return "credit_budget";
        expire.run(now - 1000);
        const byCategory = Object.fromEntries(counts.all().map(row => [row.category, row.n]));
        const all = Object.values(byCategory).reduce((total, n) => total + n, 0);
        if (all >= (priority >= 2 ? 32 : limits.rpc) || (kind !== "rpc" && (byCategory[kind] ?? 0) >= limits[kind])) return "rate_budget";
        reserve.run(now, kind);
        add.run(cycle.start, Math.floor(now / minute) * minute, priority, 1, credits, 0);
        return null;
      });
    },
    streamLease(id, subscriptions = 1, maxConnections = 4, priority = 2) {
      const now = clock();
      return atomic(() => {
        deleteSockets.run(now);
        // Renew an existing lease without counting it twice.
        const present = db.prepare("SELECT id FROM streaming WHERE id=?").get(id);
        const report = stats(now);
        if (!report.active || (priority >= 2 ? !report.open : report.remaining <= 0) ||
            (!present && sockets.get().connections >= (priority >= 2 ? maxConnections - 1 : maxConnections))) return false;
        setSocket.run(id, now + 25_000, subscriptions);
        return true;
      });
    },
    streamBytes(bytes, priority = 2) {
      if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error("Invalid streaming byte count");
      const now = clock();
      return atomic(() => {
        // Round each frame up so local accounting never assumes provider batching.
        add.run(cycle.start, Math.floor(now / minute) * minute, priority, 0, Math.ceil(bytes / 50_000), bytes);
        const report = stats(now);
        return report.active && (priority >= 2 ? report.open : report.remaining > 0);
      });
    },
    releaseStream(id) { db.prepare("DELETE FROM streaming WHERE id=?").run(id); },
    status() { deleteSockets.run(clock()); return stats(clock()); },
    close() { db.close(); },
  };
}

let shared;
export function configuredGovernor(env = process.env) {
  if (!env.DARDO_HELIUS_BUDGET_DB) return null;
  const time = (key, value) => env[key] ? Date.parse(env[key]) : value;
  const number = (key, value) => env[key] === undefined ? value : Number(env[key]);
  return shared ??= governorAt(env.DARDO_HELIUS_BUDGET_DB, {
    start: time("DARDO_HELIUS_CYCLE_START", cycleDefault.start),
    end: time("DARDO_HELIUS_CYCLE_END", cycleDefault.end),
    baseline: number("DARDO_HELIUS_BASELINE", cycleDefault.baseline),
    ceiling: number("DARDO_HELIUS_CEILING", cycleDefault.ceiling),
  });
}
