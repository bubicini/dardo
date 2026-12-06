import { DatabaseSync } from "node:sqlite";

const limits = { rpc: 40, send: 4, scan: 20, enhanced: 8 };
const cycleDefault = { start: Date.parse("2026-12-03T06:00:00Z"), end: Date.parse("2027-01-03T06:00:00Z"), baseline: 48_758, ceiling: 10_000_000 };
const minute = 60_000;
const day = 1440 * minute;
const criticalReserve = 100_000;

function charge(method, params) {
  if (method === "getProgramAccounts") return ["scan", 10];
  if (method === "getProgramAccountsV2") return ["scan", 1];
  if (method === "sendTransaction") return ["send", 1];
  if (method === "getTransactionsForAddress") {
    // Conservative until dashboard reconciliation verifies current archival billing.
    return ["enhanced", Math.max(100, 10 * Math.ceil((params?.[1]?.limit ?? 100) / 100))];
  }
  if (["getAsset", "getAssetsByOwner", "searchAssets", "getEnhancedTransactions"].includes(method)) return ["enhanced", 10];
  return ["rpc", 1];
}

export function governorAt(path, cycle = cycleDefault, clock = Date.now) {
  if (!Object.values(cycle).every(Number.isSafeInteger) || cycle.start >= cycle.end || cycle.baseline < 0 ||
      cycle.ceiling > 10_000_000 || cycle.ceiling <= cycle.baseline) throw new Error("Invalid Helius cycle baseline");
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=250; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS billing (start INTEGER PRIMARY KEY, ends INTEGER, ceiling INTEGER, baseline INTEGER, created INTEGER);
    CREATE TABLE IF NOT EXISTS usage (cycle INTEGER, minute INTEGER, priority INTEGER, calls INTEGER, credits INTEGER, bytes INTEGER,
      PRIMARY KEY(cycle,minute,priority));
    CREATE TABLE IF NOT EXISTS requests (at INTEGER, category TEXT);
    CREATE INDEX IF NOT EXISTS requests_time ON requests(at);
    CREATE TABLE IF NOT EXISTS streaming (id TEXT PRIMARY KEY, expires INTEGER, subscriptions INTEGER);
    CREATE TABLE IF NOT EXISTS dashboard (cycle INTEGER PRIMARY KEY, observed INTEGER, consumed INTEGER, local_credits INTEGER);
    CREATE TABLE IF NOT EXISTS checkpoints_usage (cycle INTEGER PRIMARY KEY, calls INTEGER, credits INTEGER, bytes INTEGER);
    INSERT OR IGNORE INTO checkpoints_usage SELECT cycle,sum(calls),sum(credits),sum(bytes) FROM usage GROUP BY cycle;
    CREATE TRIGGER IF NOT EXISTS usage_insert AFTER INSERT ON usage BEGIN
      INSERT INTO checkpoints_usage VALUES(new.cycle,new.calls,new.credits,new.bytes) ON CONFLICT(cycle)
        DO UPDATE SET calls=calls+new.calls,credits=credits+new.credits,bytes=bytes+new.bytes;
    END;
    CREATE TRIGGER IF NOT EXISTS usage_update AFTER UPDATE ON usage BEGIN
      UPDATE checkpoints_usage SET calls=calls+new.calls-old.calls, credits=credits+new.credits-old.credits,
        bytes=bytes+new.bytes-old.bytes WHERE cycle=new.cycle;
    END; COMMIT;`);
  const baseline = db.prepare("SELECT * FROM billing WHERE start=?");
  db.prepare("INSERT OR IGNORE INTO billing VALUES(?,?,?,?,?)").run(cycle.start, cycle.end, cycle.ceiling, cycle.baseline, clock());
  const current = baseline.get(cycle.start);
  if (current.ends !== cycle.end || current.ceiling !== cycle.ceiling || current.baseline !== cycle.baseline)
    throw new Error("Shared Helius cycle configuration mismatch");
  const totals = db.prepare("SELECT calls,credits,bytes FROM checkpoints_usage WHERE cycle=?");
  const usage = db.prepare(`SELECT coalesce(sum(credits),0) AS recent,
    coalesce(sum(CASE WHEN priority<=1 THEN credits ELSE 0 END),0) AS critical FROM usage WHERE cycle=? AND minute>=?`);
  const providerUsage = db.prepare("SELECT observed,consumed,local_credits FROM dashboard WHERE cycle=?");
  const saveProviderUsage = db.prepare("INSERT OR REPLACE INTO dashboard VALUES(?,?,?,?)");
  const add = db.prepare(`INSERT INTO usage VALUES(?,?,?,?,?,?) ON CONFLICT(cycle,minute,priority)
    DO UPDATE SET calls=calls+excluded.calls, credits=credits+excluded.credits, bytes=bytes+excluded.bytes`);
  const expire = db.prepare("DELETE FROM requests WHERE at<=?");
  const counts = db.prepare("SELECT category, count(*) AS n FROM requests GROUP BY category");
  const reserve = db.prepare("INSERT INTO requests VALUES(?,?)");
  const deleteSockets = db.prepare("DELETE FROM streaming WHERE expires<=?");
  const setSocket = db.prepare("INSERT OR REPLACE INTO streaming VALUES(?,?,?)");
  const sockets = db.prepare("SELECT count(*) AS connections, coalesce(sum(subscriptions),0) AS subscriptions FROM streaming");

  let projectedAt = -Infinity;
  let projection;
  function stats(now) {
    const start = Math.floor((now - day) / minute) * minute;
    if (!projection || now - projectedAt >= 5000) {
      projectedAt = now;
      projection = usage.get(cycle.start, start);
    }
    const meters = { ...(totals.get(cycle.start) ?? { credits: 0, calls: 0, bytes: 0 }), ...projection };
    const provider = providerUsage.get(cycle.start);
    const consumed = Math.max(cycle.baseline + meters.credits, provider ? provider.consumed + meters.credits - provider.local_credits : 0);
    const remaining = Math.max(0, cycle.ceiling - consumed);
    const elapsed = Math.min(day, Math.max(0, now - current.created));
    const forecast = elapsed >= 3_600_000 ? Math.ceil(meters.recent / elapsed * Math.max(0, cycle.end - now)) : null;
    const criticalProjection = elapsed >= 3_600_000 ? Math.ceil(meters.critical / elapsed * Math.min(day, Math.max(0, cycle.end - now))) : 0;
    const active = now >= cycle.start && now < cycle.end;
    const projectedOpen = forecast === null || remaining - forecast > criticalReserve + criticalProjection;
    return { ...meters, consumed, remaining, forecast, active, open: active && projectedOpen && remaining > criticalReserve + criticalProjection,
      provider: provider ?? null, warning: [95, 85, 70].find(percent => consumed * 100 >= cycle.ceiling * percent) ?? null,
      ...sockets.get() };
  }

  function atomic(action) {
    db.exec("BEGIN IMMEDIATE");
    try { const result = action(); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  }

  return {
    take(method, params, priority = 1, rateCeiling = limits.rpc) {
      if (!Number.isSafeInteger(rateCeiling) || rateCeiling < 1 || rateCeiling > limits.rpc) throw new Error("Invalid RPC rate ceiling");
      const now = clock();
      return atomic(() => {
        const [kind, credits] = charge(method, params);
        const report = stats(now);
        if (!report.active || report.remaining < credits || (priority >= 2 && report.remaining <= criticalReserve) ||
            (priority >= 3 && !report.open)) return "credit_budget";
        expire.run(now - 1000);
        const byCategory = Object.fromEntries(counts.all().map(row => [row.category, row.n]));
        const all = Object.values(byCategory).reduce((total, n) => total + n, 0);
        if (all >= Math.min(rateCeiling, priority >= 2 ? 32 : limits.rpc) || (kind !== "rpc" && (byCategory[kind] ?? 0) >= limits[kind])) return "rate_budget";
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
        const present = db.prepare("SELECT subscriptions FROM streaming WHERE id=?").get(id);
        const report = stats(now);
        if (!report.active || (priority >= 2 ? !report.open : report.remaining <= 0) ||
            !Number.isSafeInteger(subscriptions) || subscriptions < 1 || subscriptions > 100 ||
            report.subscriptions - (present?.subscriptions ?? 0) + subscriptions > 100 ||
            (!present && report.connections >= (priority >= 2 ? maxConnections - 1 : maxConnections))) return false;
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
    reconcile(consumed, observed) {
      const now = clock();
      if (!Number.isSafeInteger(consumed) || consumed < cycle.baseline || !Number.isSafeInteger(observed) ||
          observed < cycle.start || observed > now || now >= cycle.end) throw new Error("Invalid Helius usage observation");
      return atomic(() => {
        const prior = providerUsage.get(cycle.start);
        if (prior && (observed <= prior.observed || consumed < prior.consumed)) throw new Error("Stale Helius usage observation");
        const local = db.prepare("SELECT coalesce(sum(credits),0) AS credits FROM usage WHERE cycle=? AND minute<?")
          .get(cycle.start, Math.floor(observed / minute) * minute).credits;
        saveProviderUsage.run(cycle.start, observed, consumed, local);
        return stats(now);
      });
    },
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
