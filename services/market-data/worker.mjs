import { executionMints } from "../../packages/sdk/market.ts";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { configuredGovernor } from "./governor.mjs";
import { v4CatalogGovernor } from "./v4-pilot-budget.mjs";
import { finitePilotCatalogAllowed } from "./v4-finite-credit.mjs";
import { assertNativeRefreshScope, nativeWorkerExecutionMints, boundedNativeRefreshGovernor, refreshNativeMarkets } from "./native-pilot-refresh.mjs";
import { readSolUsd } from "./native-usd.mjs";
import { historicalUsdStep } from "./historical-usd.mjs";
import { compatibility, mainnetRead, sourceEngine } from "./source.mjs";
import { marketServer } from "./server.mjs";
import { seriesMillis, storeAt } from "./store.mjs";
import { TROLL, asAddress } from "./wire.mjs";
import { catalogInventoryStep, readPairs, fromMint, reviewedInventoryRevision } from "./inventory.mjs";

const env = process.env;
const mode = process.argv[2] ?? "serve";
const nativeRefresh=mode==="native-refresh";
const configured = new Set(nativeWorkerExecutionMints(mode,env.DARDO_EXECUTION_MINTS,executionMints));
const partialCandidate=env.DARDO_PARTIAL_RECEIPT_CHART==="1" && env.DARDO_PRIVATE_RPC==="1";
// Catalog hints are never execution permissions. Resolve independently from the on-chain migration proof.
const browseSeeds=partialCandidate?[...new Set((env.DARDO_CATALOG_MINTS??"").split(",").map(x=>x.trim()).filter(Boolean))]:[];
if(browseSeeds.length>12||!browseSeeds.every(asAddress))throw Error("invalid-catalog-seeds");
const browse=new Set(browseSeeds);
const path = partialCandidate ? ".dardo-data/gate6g-partial-477469907.sqlite" : env.DARDO_MARKET_DB || ".dardo-data/markets.sqlite";
const port = Number(env.DARDO_MARKET_DATA_PORT || 3180);
const pathToPins = env.DARDO_SOURCE_PINS;
const shadow = mode === "shadow";
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const messages = new Set(["invalid-native-refresh-scope","native-refresh-execution-configured","native-refresh-lock-required","native-refresh-budget-unconfigured","native-refresh-mint-scope","invalid-catalog-seeds","configuration","unapproved-program-revision", "source-elf-mismatch", "source-elf-changed", "credit_budget",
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
  if (!["serve", "once", "fingerprint", "shadow", "reconcile", "native-refresh"].includes(mode) || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("configuration");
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

  if(nativeRefresh)assertNativeRefreshScope({env,partialCandidate,browseSeeds,configured,governor});
  const store = storeAt(shadow ? ":memory:" : path);
  const file = shadow ? env.DARDO_SOURCE_SHADOW_PINS : pathToPins;
  const baseDataGovernor=env.DARDO_V4_READONLY_DATA==="1"&&governor?v4CatalogGovernor(governor,{execution:env.DARDO_V4_RPC_PACING==="1"}):governor;
  const refreshBudget=nativeRefresh?boundedNativeRefreshGovernor(governor,{allowed:finitePilotCatalogAllowed}):null;
  const dataGovernor=refreshBudget??(env.DARDO_V4_FINITE_PILOT==="1"&&baseDataGovernor?{take:(method,params,priority)=>finitePilotCatalogAllowed(method)?baseDataGovernor.take(method,params,priority):"credit_budget"}:baseDataGovernor);
  const cacheOnly=env.DARDO_V4_PILOT_CACHE_ONLY==="1";
  if(cacheOnly&&!(mode==="serve"&&partialCandidate&&env.DARDO_V4_READONLY_DATA==="1"&&env.DARDO_V4_FINITE_PILOT==="1"))throw new Error("invalid-pilot-cache-only-mode");
  const rpc = !cacheOnly && env.HELIUS_API_KEY && governor && file ? mainnetRead(env.HELIUS_API_KEY, dataGovernor) : null;
  const pins = rpc ? JSON.parse(readFileSync(file, "utf8")) : null;
  let server;
  const guard = rpc ? compatibility(rpc,pins) : null;
  const inventoryEnabled = !partialCandidate && env.DARDO_NATIVE_CATALOG === "1";
  const source = rpc ? sourceEngine(rpc, store, guard, mint => server?.change(mint),
    {oldestLookup: inventoryEnabled || browse.size>0 || env.DARDO_ARCHIVAL_LOOKUP === "1",partialCandidate,partialBackfillMints:nativeRefresh?browseSeeds:[]}) : null;
  if(nativeRefresh){
    try{
      if(!source)throw Error("developer-mainnet-unconfigured");
      await rpc("getGenesisHash",[],4);
      const report=await refreshNativeMarkets({source,store,mints:browseSeeds,budget:refreshBudget});
      console.log(JSON.stringify({kind:"DARDO_NATIVE_REFRESH_RESULT",...report,chainWrites:0,executionAuthorized:false}));
    }finally{store.close();governor.close();}
    return;
  }
  const hints = inventoryEnabled ? [...new Set((env.DARDO_TRENDING_MINTS??"").split(/[\s,]+/).filter(Boolean))] : [];
  if(hints.length>1000 || !hints.every(asAddress))throw new Error("invalid-trending-mints");
  if (mode === "once" || shadow) {
    if (!source) throw new Error("developer-mainnet-unconfigured");
    await rpc("getGenesisHash", [], 1);
    const market = await source.resolve(TROLL);
    if (!market) throw new Error("missing-troll-migration");
    const discovery = partialCandidate ? null : await source.discover();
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
  let streamStop, streamMint, nextSync = 0, nextWatch = 0, nextDiscovery = 0, nextHistory = 0, initialized = false;
  const historyRuns = new Map();
  let nextUsd=0,nextHistoricalUsd=0,nextAmountRepair=0,lastAuditReport=0;
  let nextInventory = 0, nextInventoryScan = 0, nextHints = 0, hintsCursor = 0;
  let nextBrowse=0,browseCursor=0;
  if(browseSeeds.length)store.setInventoryPriority(browseSeeds);
  function touch(mint) {
    if (mint === TROLL || (partialCandidate && !configured.has(mint) && !browse.has(mint))) return;
    const previous = watched.get(mint);
    if (watched.size >= 8 && !previous) watched.delete(watched.keys().next().value);
    watched.delete(mint);
    const view = previous ?? {};
    view.observed = Date.now();
    watched.set(mint, view);
  }
  async function sync(mint) {
    try { if(!store.market(mint)&&!(await source.resolve(mint)))return null; return await source.sync(mint); }
    catch (error) { note(error); server.change(); return null; }
  }
  server = marketServer(store, {
    source, watch: touch,
    status(mint) {
      if (Date.now() - meteredAt >= 500) { allowance = governor?.status(); meteredAt = Date.now(); }
      const coverage = store.get(`coverage:${mint}`);
      const market = store.market(mint);
      if (market && configured.has(mint)) touch(mint);
      return { open: Boolean(!partialCandidate && configured.has(mint) && source?.healthy() && allowance?.open && (mint === TROLL || market?.poolMode === "standard-observation") && !coverage?.gap &&
          coverage?.verifiedAt && Date.now() - coverage.verifiedAt <= seriesMillis), verified: Boolean(source?.healthy()),
        readers: server.viewers() };
    },
  });
  server.server.listen(port, "127.0.0.1");
  console.log(JSON.stringify({ mode, port, providerConfigured: !!source, cacheOnly }));
  try {
    while (!stopping) {
      if (!source) { await wait(1000); continue; }
      try {
        if (!initialized) { await rpc("getGenesisHash", [], 1); initialized = true; }
        const now = Date.now();
        if(now>=nextUsd&&governor.status().open){
          nextUsd=now+60000;
          try{const fx=await readSolUsd(rpc);store.recordCurrentFx(fx);server.change();console.log(JSON.stringify({kind:"NATIVE_SOL_USD_READY",...fx}));}
          catch(error){console.log(JSON.stringify({kind:"NATIVE_SOL_USD_UNAVAILABLE",reason:["usd-context","usd-account-identity","usd-feed-verification","usd-price-bound"].includes(error.message)?error.message:"rpc-unavailable",executionAuthorized:false}));}
        }
        if(partialCandidate)for(const mint of new Set([...configured,...browseSeeds]))touch(mint);
        if(browseSeeds.length&&now>=nextBrowse&&governor.status().open){
          nextBrowse=now+8_000;
          const mint=browseSeeds[browseCursor++%browseSeeds.length];
          try{
            const known=store.market(mint);
            if(!known){const market=await source.resolve(mint);console.log(JSON.stringify({mode,state:"browse-seed",mint,discovered:Boolean(market),executionAuthorized:false}));}
            else if(Date.now()-(known.reference?.observedAt??0)>30000)await source.refreshReference(mint);
          }catch(error){note(error);}
        }
        for (const [mint, view] of watched) if (now - view.observed > 120_000) watched.delete(mint);

        // Keep one globally metered WSS lease. Select by observed activity
        // with a polling fallback for every market, including on reconnect.
        if (env.DARDO_MARKET_STREAM === "1") {
          const active = [...watched].filter(([, view]) => view.events >= 8)
            .sort(([, a], [, b]) => b.events - a.events);
          const candidate = active.some(([mint]) => mint === streamMint) ? streamMint : active[0]?.[0] ?? TROLL;
          const item = store.market(candidate);
          if (item && streamMint !== candidate) {
            streamStop?.();
            streamMint = candidate;
            streamStop = wakeOnPool(item.pool, governor, () => {
              if (streamMint !== candidate) return;
              if (candidate === TROLL) nextSync = Math.min(nextSync, Date.now() + 1500);
              else {
                const view = watched.get(candidate);
                if (view) view.next = Math.min(view.next ?? Infinity, Date.now() + 8000);
                nextWatch = Math.min(nextWatch, Date.now() + 1500);
              }
            });
          }
        }
        if (now >= nextSync) {
          nextSync = now + 12_000;
          if (await source.resolve(TROLL)) {
            const result = await sync(TROLL);
            nextSync = Math.min(nextSync, Date.now() + (!result ? 15_000 : !result.caughtUp ? 2500 : 12_000));
            if (!result) nextSync = Date.now() + 15_000;
          }
        }
        if (watched.size && now >= nextWatch) {
          const due = [...watched].filter(([, view]) => (view.next ?? 0) <= now)
            .sort(([, a], [, b]) => (a.next ?? 0) - (b.next ?? 0));
          if (due.length) {
            const [mint, view] = due[0];
            nextWatch = Date.now() + 8000;
            const result = await sync(mint);
            view.events = result?.events ?? 0;
            view.next = Date.now() + (!result ? 40_000 : !result.caughtUp ? 5000 : result.events ? 20_000 : 38_000);
          }
        }
        if (!partialCandidate && now >= nextDiscovery) {
          nextDiscovery = Date.now() + 60_000;
          const result = await source.discover();
          if (!result.caughtUp) nextDiscovery = Date.now() + 5000;
        }
        if(inventoryEnabled && now>=nextInventory && governor.status().open) {
          nextInventory=Date.now()+30000;
          const checked=await guard.check(), revision=reviewedInventoryRevision(checked);
          if(hints.length && now>=nextHints) {
            nextHints=Date.now()+60000;
            const batch=hints.slice(hintsCursor,hintsCursor+50);
            const rows=await readPairs(rpc,batch.map(fromMint),checked.context);
            const end=await guard.check();
            if(reviewedInventoryRevision(end)!==revision)throw new Error("inventory-revision-changed");
            const next=(hintsCursor+batch.length)%hints.length;
            store.commitInventoryPage(revision,"inventory:hint-cursor",{next},rows,checked.context);
            hintsCursor=next;
            store.setInventoryPriority(hints);
          }
          const scan=now>=nextInventoryScan;
          if(scan)nextInventoryScan=Date.now()+120000;
          const result=await catalogInventoryStep(rpc,store,source,guard,{scan});
          console.log(JSON.stringify({mode,state:"inventory-catalog",...result}));
        }
        if(partialCandidate&&env.DARDO_PARTIAL_HISTORY==="1"&&now>=nextHistory&&governor.status().open){
          nextHistory=Date.now()+2000;
          const progress=store.get(`partial-audit-v3:${TROLL}`),coverage=store.get(`coverage:${TROLL}`),flight=Boolean(store.get(`sync:${TROLL}`)?.flight);
          const reason=!coverage?.verifiedAt?"awaiting-verified-head":progress?.done?"sweep-ended":flight?"head-catchup":"ready";
          if(reason==="ready"){
            const result=await source.auditHistory(TROLL);
            if(result)console.log(JSON.stringify({kind:"PARTIAL_HISTORY_PAGE",mint:TROLL,...result}));
          }else if(now-lastAuditReport>=60000){
            lastAuditReport=now;console.log(JSON.stringify({kind:"PARTIAL_HISTORY_STATUS",mint:TROLL,reason,progress,coverage,audit:store.receiptAudit(TROLL),executionAuthorized:false}));
          }
        }
        if(partialCandidate&&env.DARDO_PARTIAL_HISTORY==="1"&&now>=nextHistoricalUsd&&governor.status().open){
          nextHistoricalUsd=Date.now()+5000;
          // Failures here do not stop the independently verified SOL chart.
          try{
            const result=await historicalUsdStep(rpc,store,store.market(TROLL));
            if(result&&result.stage!=="complete"){server.change(TROLL);console.log(JSON.stringify({kind:"HISTORICAL_USD_PAGE",...result,executionAuthorized:false}));}
          }catch(error){
            const reason=/^historical-(fx|supply|usd|receipt)-[a-z-]+$/.test(error.message)?error.message:messages.has(error.message)?error.message:"historical-usd-unavailable";
            console.log(JSON.stringify({kind:"HISTORICAL_USD_BLOCKED",reason,executionAuthorized:false}));
            nextHistoricalUsd=Date.now()+30000;
          }
        }
        // Automatically revisit each amount-mismatch exclusion once with
        // the new historical-only decoder. No RPC when there are no candidates.
        // Same governor, two receipts per 30s; no blind retries or execution.
        if(partialCandidate&&env.DARDO_PARTIAL_HISTORY==="1"&&now>=nextAmountRepair&&governor.status().open){
          nextAmountRepair=Date.now()+30000;
          const coverage=store.get(`coverage:${TROLL}`),state=store.get(`sync:${TROLL}`);
          const pending=store.excludedAmountBatch(TROLL,1).length;
          if(coverage?.partialCandidate&&state?.head&&pending){
            try{
              const result=await source.replayHistoricalArguments(TROLL,"amount-batch",2);
              const report={kind:"H53H_HISTORY_AMOUNT_AUTO_REPLAY",at:Date.now(),...result};
              store.set("h53h-amount-replay-status",report);
              console.log(JSON.stringify(report));
              if(result.results.some(row=>row.state==="indexed"))server.change(TROLL);
            }catch(error){
              const report={kind:"H53H_HISTORY_AMOUNT_AUTO_REPLAY_BLOCKED",at:Date.now(),reason:/^[a-z0-9_-]{1,100}$/.test(error.message)?error.message:"historical-replay-failed",executionAuthorized:false};
              store.set("h53h-amount-replay-status",report);console.log(JSON.stringify(report));
              nextAmountRepair=Date.now()+60000;
            }
          }else{
            store.set("h53h-amount-replay-status",{kind:"H53H_HISTORY_AMOUNT_STATUS",at:Date.now(),reason:!coverage?.partialCandidate||!state?.head?"awaiting-verified-head":"no-unattempted-exclusions",executionAuthorized:false});
          }
        }
        if (!partialCandidate && now >= nextHistory && governor.status().open) {
          nextHistory = Date.now() + 45_000;
          const candidates = [TROLL, ...watched.keys(), "catalog"];
          for (const candidate of historyRuns.keys()) if (!candidates.includes(candidate)) historyRuns.delete(candidate);
          const due = candidates.filter(mint => {
            if (mint === "catalog") return true;
            const coverage = store.get(`coverage:${mint}`);
            return coverage?.since && !coverage.gap && coverage.through - coverage.since < 86460 &&
              !store.get(`backfill:${mint}`)?.done;
          }).sort((a, b) => (historyRuns.get(a) ?? 0) - (historyRuns.get(b) ?? 0));
          if (due.length) {
            const mint = due[0];
            historyRuns.set(mint, Date.now());
            if (mint === "catalog") await source.discover({ historical: true });
            else await source.backfill(mint);
          }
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
    store.close();
    governor?.close();
  }
}

main().catch(error => { note(error); process.exitCode = 1; });
