// Isolated diagnostic. Never writes to the live catalog, never signs.
// The fingerprint is a candidate census identity, not execution approval.
import { readFileSync, lstatSync, existsSync, realpathSync } from "node:fs";
import { resolve,dirname,basename } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { configuredGovernor } from "./governor.mjs";
import { compatibility, mainnetRead } from "./source.mjs";
import { fromMint } from "./inventory.mjs";
import { censusPage,grossPairs } from "./gross-census.mjs";
import { assert,asAddress } from "./wire.mjs";
const env=process.env,emit=(kind,fields)=>console.log(JSON.stringify({kind,...fields}));
let governor,db,calls=0;
try{
  assert(env.HELIUS_API_KEY&&env.DARDO_HELIUS_BUDGET_DB,"developer-mainnet-unconfigured");
  governor=configuredGovernor();
  const rpc=mainnetRead(env.HELIUS_API_KEY,{take(method,params,priority){
    if(calls>=500)return "credit_budget";
    const denied=governor.take(method,params,priority);if(!denied)calls++;return denied;
  }});
  const pins=JSON.parse(readFileSync(new URL("./census-observed-pins.json",import.meta.url),"utf8"));
  await rpc("getGenesisHash",[],1);
  const guard=compatibility(rpc,pins);
  let checked;
  try{checked=await guard.check();}catch(e){
    if(["unapproved-program-revision","source-elf-mismatch"].includes(e.message))
      emit("REVISION_CHANGED",{observed:await compatibility(rpc).fingerprint(),executionAuthorized:false});
    throw e;
  }
  emit("CENSUS_REVISION",{...checked,pricingApproved:false,executionAuthorized:false});
  const path=".dardo-data/gross-census-477469907.sqlite";
  if(existsSync(path)){const stat=lstatSync(path);assert(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1,"census-db-not-isolated");}
  const canonical=x=>{const p=resolve(x);return existsSync(p)?realpathSync(p):resolve(realpathSync(dirname(p)),basename(p));};
  assert(canonical(path)!==canonical(env.DARDO_MARKET_DB??".dardo-data/markets.sqlite")&&
    canonical(path)!==canonical(env.DARDO_HELIUS_BUDGET_DB),"census-db-not-isolated");
  db=new DatabaseSync(path);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=250; CREATE TABLE IF NOT EXISTS progress(key TEXT PRIMARY KEY,data TEXT); CREATE TABLE IF NOT EXISTS gross(revision TEXT,mint TEXT,amount TEXT,slot INTEGER,data TEXT,PRIMARY KEY(revision,mint)); CREATE INDEX IF NOT EXISTS gross_rank ON gross(revision,amount DESC,mint)");
  const save=db.prepare("INSERT INTO gross VALUES(?,?,?,?,?) ON CONFLICT(revision,mint) DO UPDATE SET amount=excluded.amount,slot=excluded.slot,data=excluded.data WHERE excluded.slot>=gross.slot");
  const remove=db.prepare("DELETE FROM gross WHERE revision=? AND mint=? AND slot<=?");
  const progress=db.prepare("INSERT OR REPLACE INTO progress VALUES(?,?)");
  const store={get:key=>JSON.parse(db.prepare("SELECT data FROM progress WHERE key=?").get(key)?.data??"null"),
    commit(revision,key,state,rows,rejected,slot){
      db.exec("BEGIN IMMEDIATE");try{
        for(const x of rejected)remove.run(revision,x.mint,slot);
        for(const x of rows)save.run(revision,x.mint,x.grossQuote.padStart(20,"0"),x.slot,JSON.stringify(x));
        progress.run(key,JSON.stringify(state));db.exec("COMMIT");
      }catch(e){db.exec("ROLLBACK");throw e;}
    }};
  const extra=env.DARDO_TRENDING_FILE?readFileSync(env.DARDO_TRENDING_FILE,"utf8"):"";
  assert(extra.length<=100000,"invalid-trending-file");
  const hints=[...new Set([...(env.DARDO_TRENDING_MINTS??"").split(/[\s,]+/).filter(Boolean),...extra.split(/[\s,]+/).filter(Boolean),
    "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2","4nudep46jxo3zfFX17dtVGDSrw2PGGHuVioxXLbypump",
    "CM65K38bqGePYkNQBjGRRDYMhyxgh9xTQg2HPQTFpump","7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump",
    "BJL6UgRceGFc5JVtX7EPrVQdCbertqNtyVdAFWyHETCH","9TKbd3VFaMSXsEAicD9JVQWpWwAoLi4fSgWmZL2cpump",
    "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM","52a6B3qpwGN9daQBTu8kvbXQVgThuiGMJE1mmCEgpump",
    "38M2z4UCfZEkUHFzD48vhKQhFhNyRGto8pZbLjNipump"])];
  assert(hints.length<=1000&&hints.every(asAddress),"invalid-trending-mints");
  const revision=checked.revisions.map(x=>x.payloadSha).join(":");
  const hintRows=await grossPairs(rpc,hints.map(fromMint),checked.context);
  const end=await guard.check();
  assert(end.revisions.map(x=>x.payloadSha).join(":")===revision,"census-revision-changed");
  store.commit(revision,"hints",{count:hints.length},hintRows.rows,hintRows.rejected,checked.context);
  emit("TRENDING_CENSUS",{...hintRows,pricingApproved:false});
  const pages=Number(env.DARDO_CENSUS_PAGES??10);
  assert(Number.isInteger(pages)&&pages>=1&&pages<=20,"census-bounds");
  let state;
  for(let n=0;n<pages;n++){
    state=await censusPage(rpc,guard,store);
    if(state.done)break;
  }
  // Refresh the highest gross balances in bounded batches; still no net-liquidity inference.
  const top=db.prepare("SELECT data FROM gross WHERE revision=? ORDER BY amount DESC,mint LIMIT 100").all(revision).map(x=>JSON.parse(x.data));
  const fresh=await guard.check(),rechecked=await grossPairs(rpc,top.map(x=>fromMint(x.mint)),fresh.context);
  assert((await guard.check()).revisions.map(x=>x.payloadSha).join(":")===revision,"census-revision-changed");
  store.commit(revision,"top-refresh",{slot:fresh.context},rechecked.rows,rechecked.rejected,fresh.context);
  const total=db.prepare("SELECT count(*) n FROM gross WHERE revision=?").get(revision).n;
  emit("GROSS_CENSUS",{...state,distinctMeasured:total,scope:"historical-canonical-wsol-header-prefix",
    completePrefixScan:state.done,top:rechecked.rows.sort((a,b)=>BigInt(a.grossQuote)>BigInt(b.grossQuote)?-1:BigInt(a.grossQuote)<BigInt(b.grossQuote)?1:a.mint.localeCompare(b.mint)),
    pricingApproved:false,executionAuthorized:false});
}catch(e){emit("BLOCKED",{reason:/^[a-z0-9-]{1,100}$/.test(e?.message??"")?e.message:"gross-census-failed",rpcCode:e?.rpcCode});process.exitCode=1;}
finally{emit("USAGE_ESTIMATE",{calls,remaining:governor?.status().remaining});db?.close();governor?.close();}
