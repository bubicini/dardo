import { DatabaseSync } from "node:sqlite";
import { INTERVALS, assert } from "./wire.mjs";
import { displayCap } from "./native-usd.mjs";
import { supplyAt, usdTrade } from "./historical-usd.mjs";

const schema = `
  CREATE TABLE IF NOT EXISTS markets (mint TEXT PRIMARY KEY, pool TEXT UNIQUE, symbol TEXT, name TEXT, data TEXT);
  CREATE TABLE IF NOT EXISTS migration_catalog (mint TEXT PRIMARY KEY, slot INTEGER NOT NULL, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS checkpoints (key TEXT PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS inventory_pools (revision TEXT NOT NULL, mint TEXT NOT NULL, usable_key TEXT NOT NULL, slot INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(revision,mint));
  CREATE INDEX IF NOT EXISTS inventory_rank ON inventory_pools(revision,usable_key DESC,mint);
  CREATE TABLE IF NOT EXISTS inventory_attempts (revision TEXT NOT NULL,mint TEXT NOT NULL,retry_at INTEGER NOT NULL,PRIMARY KEY(revision,mint));
  CREATE TABLE IF NOT EXISTS inventory_priority (mint TEXT PRIMARY KEY, rank INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS discovery_quarantine (mint TEXT PRIMARY KEY, revision TEXT NOT NULL, reason TEXT NOT NULL, checked INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS historical_fx (signature TEXT NOT NULL,slot INTEGER NOT NULL,time INTEGER NOT NULL,published INTEGER NOT NULL,usd REAL NOT NULL,PRIMARY KEY(signature,published));
  CREATE INDEX IF NOT EXISTS historical_fx_slot ON historical_fx(slot DESC,published DESC);
  CREATE TABLE IF NOT EXISTS historical_fx_gaps (signature TEXT PRIMARY KEY,slot INTEGER NOT NULL,time INTEGER NOT NULL,reason TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS historical_fx_gaps_slot ON historical_fx_gaps(slot);
  CREATE TABLE IF NOT EXISTS historical_supply_changes (mint TEXT NOT NULL,signature TEXT NOT NULL,slot INTEGER NOT NULL,delta TEXT NOT NULL,PRIMARY KEY(mint,signature));
  CREATE INDEX IF NOT EXISTS historical_supply_slot ON historical_supply_changes(mint,slot);
  CREATE TABLE IF NOT EXISTS receipt_audit (mint TEXT NOT NULL,signature TEXT NOT NULL,slot INTEGER NOT NULL,time INTEGER,state TEXT NOT NULL,reason TEXT,PRIMARY KEY(mint,signature));
  CREATE INDEX IF NOT EXISTS receipt_audit_window ON receipt_audit(mint,state,time);
  CREATE TABLE IF NOT EXISTS swaps (
    mint TEXT, signature TEXT, outer_ix INTEGER, inner_ix INTEGER, slot INTEGER, ordinal INTEGER, time INTEGER,
    price TEXT, quote TEXT, base TEXT, side TEXT, kind TEXT NOT NULL DEFAULT 'swap', PRIMARY KEY (mint, signature, outer_ix, inner_ix)
  );
  CREATE INDEX IF NOT EXISTS swaps_time ON swaps(mint, time, slot, ordinal, outer_ix, inner_ix);
  CREATE INDEX IF NOT EXISTS swaps_order ON swaps(mint, slot DESC, ordinal DESC, outer_ix DESC, inner_ix DESC);
  CREATE TABLE IF NOT EXISTS candles (
    mint TEXT, interval INTEGER, time INTEGER, open TEXT, high TEXT, low TEXT, close TEXT, quote TEXT, trades INTEGER,
    first_slot INTEGER, first_ordinal INTEGER, first_outer INTEGER, first_inner INTEGER,
    last_slot INTEGER, last_ordinal INTEGER, last_outer INTEGER, last_inner INTEGER,
    PRIMARY KEY (mint, interval, time)
  );
`;

export const seriesMillis = 45_000;

function comparison(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

export function storeAt(path) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout = 250; PRAGMA journal_mode = WAL;");
  db.exec(schema);
  if (!db.prepare("PRAGMA table_info(swaps)").all().some(row => row.name === "kind"))
    db.exec("ALTER TABLE swaps ADD COLUMN kind TEXT NOT NULL DEFAULT 'swap'");
  const read = db.prepare("SELECT json FROM checkpoints WHERE key = ?");
  const write = db.prepare("INSERT OR REPLACE INTO checkpoints VALUES (?,?)");
  const get = key => JSON.parse(read.get(key)?.json ?? "null");
  const set = (key, data) => write.run(key, JSON.stringify(data));
  const putInventory = db.prepare("INSERT INTO inventory_pools VALUES(?,?,?,?,?) ON CONFLICT(revision,mint) DO UPDATE SET usable_key=excluded.usable_key,slot=excluded.slot,data=excluded.data WHERE excluded.slot>=inventory_pools.slot");
  const listInventory = db.prepare("SELECT data FROM inventory_pools WHERE revision=? ORDER BY usable_key DESC,mint LIMIT ? OFFSET ?");
  const countInventory = db.prepare("SELECT count(*) AS n FROM inventory_pools WHERE revision=? AND usable_key>=?");
  const usableKey = value => { const n=BigInt(value); assert(n>=0n&&n<=0xffffffffffffffffn,"invalid-inventory-amount"); return String(n).padStart(20,"0"); };
  const pendingInventory = db.prepare(`SELECT p.data FROM inventory_pools p
    LEFT JOIN markets m ON p.mint=m.mint LEFT JOIN inventory_attempts a ON p.revision=a.revision AND p.mint=a.mint
    LEFT JOIN inventory_priority h ON p.mint=h.mint
    WHERE p.revision=? AND m.mint IS NULL AND p.usable_key>? AND coalesce(a.retry_at,0)<=?
    ORDER BY CASE WHEN h.rank IS NULL THEN 1 ELSE 0 END,h.rank,p.usable_key DESC,p.mint LIMIT ?`);
  const putAttempt = db.prepare("INSERT OR REPLACE INTO inventory_attempts VALUES(?,?,?)");
  const putPriority = db.prepare("INSERT OR REPLACE INTO inventory_priority VALUES(?,?)");
  const marketByMint = db.prepare("SELECT data FROM markets WHERE mint = ?");
  const market = mint => JSON.parse(marketByMint.get(mint)?.data ?? "null");
  const find = db.prepare("SELECT m.data FROM markets m LEFT JOIN inventory_priority h ON m.mint=h.mint WHERE instr(lower(m.symbol), ?) > 0 OR instr(lower(m.name), ?) > 0 OR m.mint = ? ORDER BY m.mint = ? DESC, CASE WHEN h.rank IS NULL THEN 1 ELSE 0 END,h.rank,m.mint LIMIT 128 OFFSET ?");
  const saveMarket = db.prepare("INSERT OR REPLACE INTO markets VALUES(?,?,?,?,?)");
  const saveProof = db.prepare("INSERT OR IGNORE INTO migration_catalog VALUES(?,?,?)");
  const readProof = db.prepare("SELECT data FROM migration_catalog WHERE mint=?");
  const receipts = db.prepare(`SELECT signature,outer_ix AS outer,inner_ix AS inner,slot,ordinal AS ordinal,time,price,quote,base,side,kind
    FROM swaps WHERE mint=? AND slot<=? ORDER BY slot DESC,ordinal DESC,outer_ix DESC,inner_ix DESC LIMIT 100`);
  const quarantined = db.prepare("SELECT reason FROM discovery_quarantine WHERE mint=? AND revision=? AND checked>=?");
  const quarantine = db.prepare("INSERT OR REPLACE INTO discovery_quarantine VALUES(?,?,?,?)");
  const trimQuarantine = db.prepare("DELETE FROM discovery_quarantine WHERE mint IN (SELECT mint FROM discovery_quarantine ORDER BY checked DESC, mint LIMIT -1 OFFSET 128)");
  const putFx=db.prepare("INSERT OR IGNORE INTO historical_fx VALUES(?,?,?,?,?)");
  const putFxGap=db.prepare("INSERT OR REPLACE INTO historical_fx_gaps VALUES(?,?,?,?)");
  const fxGap=db.prepare("SELECT 1 AS gap FROM historical_fx_gaps WHERE slot>=? AND slot<=? LIMIT 1");
  const putSupply=db.prepare("INSERT OR IGNORE INTO historical_supply_changes VALUES(?,?,?,?)");
  const supplyRows=db.prepare("SELECT slot,delta,1 AS changed FROM historical_supply_changes WHERE mint=? AND slot<=? ORDER BY slot DESC");
  const fxSameSlot=db.prepare("SELECT 1 AS present FROM historical_fx WHERE slot=? AND signature NOT LIKE 'account:%' LIMIT 1");
  const fxAt=db.prepare("SELECT slot,time,published AS publishTime,usd FROM historical_fx WHERE slot<? AND time<=? AND time>=? AND published<=? ORDER BY slot DESC,published DESC LIMIT 1");
  const bucketSwaps=db.prepare("SELECT slot,time,price FROM swaps WHERE mint=? AND time>=? AND time<? ORDER BY slot,ordinal,outer_ix,inner_ix LIMIT 50001");
  const auditPut=db.prepare("INSERT OR REPLACE INTO receipt_audit VALUES(?,?,?,?,?,?)");
  const auditCount=db.prepare("SELECT state,reason,count(*) AS n FROM receipt_audit WHERE mint=? GROUP BY state,reason");
  const auditExcluded=db.prepare("SELECT signature,slot,time,reason FROM receipt_audit WHERE mint=? AND state='excluded' ORDER BY slot DESC LIMIT 30");
  const insert = db.prepare("INSERT OR IGNORE INTO swaps(mint,signature,outer_ix,inner_ix,slot,ordinal,time,price,quote,base,side,kind) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
  const getBucket = db.prepare("SELECT * FROM candles WHERE mint=? AND interval=? AND time=?");
  const writeBucket = db.prepare("INSERT OR REPLACE INTO candles VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  const readSeries = db.prepare("SELECT time,open,high,low,close,quote,trades FROM candles WHERE mint=? AND interval=? ORDER BY time DESC LIMIT 420");
  const latest = db.prepare("SELECT time,price FROM swaps WHERE mint=? ORDER BY slot DESC,ordinal DESC,outer_ix DESC,inner_ix DESC LIMIT 1");
  const previous = db.prepare("SELECT price FROM swaps WHERE mint=? AND time<=? ORDER BY slot DESC,ordinal DESC,outer_ix DESC,inner_ix DESC LIMIT 1");
  const daily = db.prepare("SELECT quote FROM candles WHERE mint=? AND interval=60 AND time>=? AND time<? ORDER BY time");

  function aggregate(mint, event) {
    const order = [event.slot, event.order, event.outer, event.inner];
    for (const interval of Object.values(INTERVALS)) {
      const time = Math.floor(event.time / interval) * interval;
      const old = getBucket.get(mint, interval, time);
      let first = order, last = order, open = event.price, close = event.price, high = event.price, low = event.price;
      if (old) {
        const before = [old.first_slot, old.first_ordinal, old.first_outer, old.first_inner];
        const after = [old.last_slot, old.last_ordinal, old.last_outer, old.last_inner];
        if (comparison(order, before) >= 0) { first = before; open = old.open; }
        if (comparison(order, after) <= 0) { last = after; close = old.close; }
        if (BigInt(old.high) > BigInt(high)) high = old.high;
        if (BigInt(old.low) < BigInt(low)) low = old.low;
      }
      writeBucket.run(mint, interval, time, open, high, low, close,
        String(BigInt(event.quote) + BigInt(old?.quote ?? 0)), 1 + (old?.trades ?? 0), ...first, ...last);
    }
  }

  return {
    market, get, set, close: () => db.close(),
    commitInventoryPage(revision,key,state,rows,slot) {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const row of rows) putInventory.run(revision,row.mint,usableKey(row.ok?row.usable:0),row.slot??slot,JSON.stringify(row));
        set(key,state);
        db.exec("COMMIT");
      } catch(error) { db.exec("ROLLBACK"); throw error; }
    },
    inventoryRows(revision,limit=100,offset=0) {
      assert(Number.isInteger(limit)&&limit>=1&&limit<=1000&&Number.isSafeInteger(offset)&&offset>=0,"inventory-page-bounds");
      return listInventory.all(revision,limit,offset).map(row=>JSON.parse(row.data));
    },
    inventoryCount(revision,minUsable=0n) { return countInventory.get(revision,usableKey(minUsable)).n; },
    inventoryPending(revision,limit=2,now=Date.now()) {
      assert(Number.isInteger(limit)&&limit>=1&&limit<=32,"inventory-queue-bounds");
      return pendingInventory.all(revision,usableKey(0n),now,limit).map(row=>JSON.parse(row.data));
    },
    inventoryAttempt(revision,mint,retryAt) { putAttempt.run(revision,mint,retryAt); },
    setInventoryPriority(mints) {
      assert(Array.isArray(mints)&&mints.length<=1000,"inventory-priority-bounds");
      db.exec("BEGIN IMMEDIATE");
      try { db.exec("DELETE FROM inventory_priority"); mints.forEach((mint,rank)=>putPriority.run(mint,rank)); db.exec("COMMIT"); }
      catch(error) { db.exec("ROLLBACK"); throw error; }
    },
    quarantineReason(mint, revision) { return quarantined.get(mint, revision, Date.now() - 600_000)?.reason ?? null; },
    quarantine(mint, revision, reason) { quarantine.run(mint, revision, reason, Date.now()); trimQuarantine.run(); },
    proof(mint) { return JSON.parse(readProof.get(mint)?.data ?? "null"); },
    saveProof(item) { saveProof.run(item.mint, item.slot, JSON.stringify(item)); },
    indexedVolume24h(mint,now=Date.now()){
      const end=Math.floor(now/60000)*60,start=end-86400,c=get("coverage:"+mint);
      const complete=!!c&&!c.gap&&c.since<=start&&c.through>=end&&now-c.verifiedAt<=seriesMillis;
      const rows=daily.all(mint,start,end);
      return {lamports:rows.length||complete?String(rows.reduce((sum,row)=>sum+BigInt(row.quote),0n)):null,complete};
    },
    change24hBps(mint,now=Date.now()){
      const c=get("coverage:"+mint),end=Math.floor((c?.through??0)/60)*60,start=end-86400;
      if(!c||c.gap||!Number.isSafeInteger(c.since)||c.since>start||now-c.verifiedAt>seriesMillis)return null;
      const first=previous.get(mint,start-1),last=previous.get(mint,end-1);
      return first&&last&&BigInt(first.price)>0n?String((BigInt(last.price)-BigInt(first.price))*10000n/BigInt(first.price)):null;
    },
    search(query, offset = 0) { return find.all(query.toLowerCase(), query.toLowerCase(), query, query, offset).map(row => JSON.parse(row.data)); },
    trades(mint, throughSlot) { return receipts.all(mint, throughSlot); },
    register(item) {
      saveMarket.run(item.mint, item.pool, item.symbol, item.name, JSON.stringify(item));
    },
    recordCurrentFx(fx){
      putFx.run("account:"+fx.context,fx.context,fx.observedTime,fx.publishTime,fx.usd);
      set("sol-usd",fx);
    },
    commitHistoricalUsd(key,checkpoint,samples,mint,changes,gaps=[]){
      db.exec("BEGIN IMMEDIATE");
      try{
        for(const x of samples)putFx.run(x.signature,x.slot,x.time,x.publishTime,x.usd);
        for(const x of gaps)putFxGap.run(x.signature,x.slot,x.time,x.reason);
        for(const x of changes)putSupply.run(mint,x.signature,x.slot,x.delta);
        set(key,checkpoint);db.exec("COMMIT");
      }catch(error){db.exec("ROLLBACK");throw error;}
    },
    receiptAudit(mint){return {counts:auditCount.all(mint),excluded:auditExcluded.all(mint)};},
    excludedAmountBatch(mint,limit){
      // Bounded traversal, skip already attempted rows for this decoder revision.
      return db.prepare("SELECT signature,slot,time,reason FROM receipt_audit WHERE mint=? AND state='excluded' AND reason='swap-cpi-amount-mismatch' ORDER BY slot DESC,signature").all(mint)
        .filter(row=>!get("h53h-amount-v2:"+row.signature)).slice(0,limit);
    },
    apply(mint, events, coverage, sync, refreshed = null, historical = null, audit = null) {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const event of events) {
          const row = insert.run(mint, event.signature, event.outer, event.inner, event.slot, event.order,
            event.time, event.price, event.quote, event.base, event.side, event.kind ?? "swap");
          if (row.changes) aggregate(mint, event);
        }
        if(audit){
          for(const row of audit.rows)auditPut.run(mint,row.signature,row.slot,row.time??null,row.state,row.reason??null);
          if(audit.checkpoint)set(audit.key??`partial-audit-v2:${mint}`,audit.checkpoint);
        }
        set(`coverage:${mint}`, coverage);
        set(`sync:${mint}`, sync);
        if (historical) set(`backfill:${mint}`, historical);
        if (refreshed) saveMarket.run(refreshed.mint, refreshed.pool, refreshed.symbol, refreshed.name, JSON.stringify(refreshed));
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    snapshot(mint, timeframe, now = Date.now()) {
      const item = market(mint);
      if (!item) return null;
      const storedCoverage=get(`coverage:${mint}`),auditProgress=get(`partial-audit-v3:${mint}`)??get(`partial-audit-v2:${mint}`);
      const audit=storedCoverage?.partialCandidate?auditCount.all(mint):[];
      const coverage=storedCoverage?.partialCandidate?{...storedCoverage,audit:{pages:auditProgress?.pages??0,done:auditProgress?.done??false,migrationSeen:auditProgress?.migrationSeen??false,endReason:auditProgress?.endReason??null,headSeen:auditProgress?.headSeen??false,excluded:audit.filter(r=>r.state==="excluded").reduce((n,r)=>n+r.n,0),indexed:audit.filter(r=>r.state==="indexed").reduce((n,r)=>n+r.n,0),oldestSlot:auditProgress?.oldestSlot??null}}:storedCoverage;
      const seconds = INTERVALS[timeframe];
      assert(seconds, "bad-timeframe");
      const spot = latest.get(mint) ?? null;
      const stale = !coverage?.verifiedAt || now - coverage.verifiedAt > seriesMillis;
      const end = Math.floor((coverage?.through ?? 0) / 60) * 60;
      const start = end - 86400;
      const full = !stale && !coverage?.gap && Number.isSafeInteger(coverage?.since) && coverage.since <= start;
      const reference = full && previous.get(mint, start - 1);
      const completedPrice = full && previous.get(mint, end - 1);
      const candles=readSeries.all(mint,seconds).reverse();
      const anchor=get("historical-supply-v1:"+mint),fxProgress=get("historical-fx-v1");
      const changes=anchor?supplyRows.all(mint,anchor.slot):[];
      // Bound work per snapshot. An incomplete USD candle is omitted, not
      // scaled by a current price or interpolated across an unknown interval.
      let remaining=50000;
      const usdCandles=[];
      if(anchor&&fxProgress)for(const candle of [...candles].reverse()){
        if(candle.trades>remaining)break;
        remaining-=candle.trades;
        const trades=bucketSwaps.all(mint,candle.time,candle.time+seconds);
        if(trades.length!==candle.trades)continue;
        let values=[],ok=true;
        for(const event of trades){
          const fx=fxAt.get(event.slot,event.time,event.time-120,event.time);
          const covered=Number.isSafeInteger(fxProgress.oldestSlot)&&event.slot>fxProgress.oldestSlot&&event.slot<=fxProgress.throughSlot;
          const value=covered&&fx&&fx.slot>fxProgress.oldestSlot&&!fxSameSlot.get(event.slot)&&!fxGap.get(fx.slot,event.slot)?usdTrade(event,fx,supplyAt(anchor,event.slot,changes),item.decimals):null;
          if(value===null){ok=false;break;}values.push(value);
        }
        if(ok&&values.length)usdCandles.push({time:candle.time,open:values[0],close:values.at(-1),high:values.reduce((a,b)=>Math.max(a,b)),low:values.reduce((a,b)=>Math.min(a,b)),trades:candle.trades,quote:candle.quote});
      }
      usdCandles.reverse();
      return { mint, timeframe, usdCandles,usdHistory:{basis:"historical-receiver-cpi-and-mint-supply",complete:usdCandles.length===candles.length&&candles.length>0,matched:usdCandles.length,total:candles.length,executionAuthorized:false}, market: {...item,usdCap:displayCap(item,get("sol-usd"),now)}, readiness: {
          discovered: true, dataAvailable: !stale && !coverage?.gap && Boolean(spot),
          complete24h: full, eligibility: "unassessed", execution: "requires-devnet-verification",
        }, state: stale ? "stale" : coverage.gap ? "partial" : spot ? "live" : "empty",
        coverage, spot, candles,
        metrics: full ? {
          volume24h: String(daily.all(mint, start, end).reduce((sum, row) => sum + BigInt(row.quote), 0n)),
          change24hBps: reference && completedPrice ? String((BigInt(completedPrice.price) - BigInt(reference.price)) * 10000n / BigInt(reference.price)) : null,
          from: start, through: end,
        } : null };
    },
  };
}
