#!/usr/bin/env node
// Read-only, bounded evidence collector. No keypair, wallet, signing or send methods.
import {createHash} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const PROGRAM="GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM";
const GENESIS="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const KEEPER="C5WZ4RBfiAxQPBfFZmv7yXPPAV19FqXUjHErVwg4PSXZ";
const LOADER="BPFLoaderUpgradeab1e11111111111111111111111";
const START=Date.parse("2026-12-02T00:00:00Z")/1000;
const LABELS=new Map([["5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa","Long · 01"],["4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs","Long · 02"],["5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE","Short · 01"],["njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE","Short · 02"]]);
const SEEDS=["5WsrEf6NaQkqVJhghY2Q94v8QWPh59PGAx3dytDNtC4fa8ethHJ9ctQC7dAXXdVnSCiHd7q4T9eknySidfNpykWa","4tLdCu7PyDmk2bG4rhfeWpQ946ZCLjHb52gXSvEf6ERFKju5sraaXyAzpK198BB9LJKFJLCxWZcSiPyN3acZKkJs","5YzMRbsSdUn67qipbnjptdhngbKweMESCmrmJjCYW4cHETHVijBcNLjjNFNwwX5WMSTZDuTsrmPqkH2qb4TqgcPE","njNX3npSqSwhgdrh96bQh1rTEKkcU58TdVLQwXoYKWSjDY2j4sw76xa1vVtELLL3naCKVhmDnErGhZkTuC1HYBE","p1HfboAHEZuBbXSF5BURQBaij42yyKhpzS2LggfLfg6LG82ChyhNT4wwxLs4mr2S4CdSKHYYTtPCYEXX5k5cQ6R"];
const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(s){let n=0n;for(const c of s){const i=alphabet.indexOf(c);if(i<0)throw Error("invalid instruction data");n=n*58n+BigInt(i);}let hex=n.toString(16);if(hex.length%2)hex="0"+hex;const bytes=n===0n?Buffer.alloc(0):Buffer.from(hex,"hex");return Buffer.concat([Buffer.alloc(s.match(/^1*/)[0].length),bytes]);}
const names={"trading":["open_position","open_reserved_position","open_delegated","open_reserved_delegated","close_position","close_position_to_wallet","close_delegated","open_hybrid_position","close_hybrid_position","place_hybrid_order","cancel_hybrid_order","fill_hybrid_order","fill_hybrid_order_partial","close_hybrid_pair"],"oracle":["update_price","update_dual_price","publish_fixture_price"],"keeper":["settle_position","settle_hybrid_position","settle_hybrid_pair"],"protocol":["initialize_config","propose_market","initialize_market_vaults","initialize_live_market","initialize_dual_source","activate_market","pause_market","initialize_user_margin","initialize_lp_position","deposit_margin","withdraw_margin","deposit_lp","withdraw_lp","initialize_profit_policy","initialize_session","authorize_session","revoke_session","update_profit_policy","authorize_reserved_session","close_reserved_session","initialize_hybrid_master","fund_hybrid_master","withdraw_hybrid_master","initialize_hybrid_bucket","stage_hybrid_risk_v2","activate_hybrid_risk_v2","renew_hybrid_risk_v2","expand_hybrid_risk_v2","authorize_hybrid_single_source","activate_hybrid_bucket","pause_hybrid_bucket","initialize_hybrid_trader"]};
const codes=new Map(Object.entries(names).flatMap(([category,list])=>list.map(name=>[createHash("sha256").update("global:"+name).digest("hex").slice(0,16),{category,name}])));
export function classify(tx,signature,cutoff){
 if(!tx||tx.meta?.err!==null||!Number.isInteger(tx.slot)||tx.slot>cutoff||!Number.isFinite(tx.blockTime)||tx.blockTime<START||tx.transaction?.signatures?.[0]!==signature)return null;
 const msg=tx.transaction.message,keys=msg.accountKeys.map(k=>typeof k==="string"?k:k.pubkey);
 const instructions=[...(msg.instructions??[]),...(tx.meta.innerInstructions??[]).flatMap(x=>x.instructions??[])];
 const tags=new Set(),decoded=new Set();
 const keeperSigned=msg.accountKeys.some(k=>typeof k!=="string"&&k.pubkey===KEEPER&&k.signer===true);
 for(const ix of instructions){
  const pid=ix.programId??keys[ix.programIdIndex];
  const accounts=(ix.accounts??[]).map(k=>typeof k==="number"?keys[k]:k);
  if(pid===PROGRAM){let match;try{match=codes.get(base58(ix.data??"").subarray(0,8).toString("hex"));}catch{}tags.add(match?.category==="keeper"&&!keeperSigned?"other":match?.category??"other");decoded.add(match?.name??"unknown_program_instruction");}
  else if(pid===LOADER&&accounts.includes(PROGRAM)){tags.add("protocol");decoded.add("upgradeable_loader_program_account");}
 }
 if(!tags.size)return null;
 const category=["trading","keeper","oracle","protocol","other"].find(x=>tags.has(x));
 return {signature,slot:tx.slot,blockTime:tx.blockTime,category,label:LABELS.get(signature)??category,secondary:[...tags].filter(t=>t!==category),instructions:[...decoded],result:"FINALIZED_OK",explorer:"https://explorer.solana.com/tx/"+signature+"?cluster=devnet"};
}
async function main(){
 const raw=(process.env.DARDO_EVIDENCE_RPC||"https://api.devnet.solana.com").trim().replace(/^["\']|["\']$/g,"").trim();
 const endpoint=/^https:\/\//i.test(raw)?raw:/^[a-z0-9.-]+\.[a-z]{2,}(?:\/|\?|$)/i.test(raw)?"https://"+raw:raw;
 let url;try{url=new URL(endpoint);}catch{throw Error("Invalid RPC input: paste the complete HTTPS Devnet endpoint, not only the API key.");}if(url.protocol!=="https:"||url.username||url.password||!url.hostname)throw Error("HTTPS RPC required");
 const out=resolve(process.argv[2]||"./dardo-evidence-output");await mkdir(out,{recursive:true});
 const maxCalls=6500,maxPages=12,concurrency=4,limit=1000;let calls=0,last=0;const failures=[];
 async function rpc(method,params){
  if(calls>=maxCalls)throw Error("read budget exhausted");
  calls++;const now=Date.now(),at=Math.max(now,last+160);last=at;if(at>now)await new Promise(r=>setTimeout(r,at-now));
  let res;try{res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:calls,method,params}),signal:AbortSignal.timeout(15000)});}catch{throw Error("RPC transport failure");}
  if(!res.ok)throw Error("RPC HTTP "+res.status);
  const data=await res.json().catch(()=>{throw Error("invalid RPC JSON");});if(data.error)throw Error("RPC "+method+" code "+data.error.code);return data.result;
 }
 if(await rpc("getGenesisHash",[])!==GENESIS)throw Error("not Solana Devnet");
 const cutoff=await rpc("getSlot",[{commitment:"finalized"}]),snapshotUtc=new Date().toISOString();
 if(!Number.isInteger(cutoff))throw Error("invalid finalized slot");
 const signatures=new Map();let before,historyEnded=false,pages=0;
 try{for(;pages<maxPages;pages++){
  const page=await rpc("getSignaturesForAddress",[PROGRAM,{commitment:"finalized",limit,...(before?{before}:{})}]);
  if(!Array.isArray(page))throw Error("invalid signatures page");if(!page.length){historyEnded=true;break;}
  for(const row of page){if(row.slot<=cutoff&&row.err===null&&row.confirmationStatus==="finalized"&&(row.blockTime==null||row.blockTime>=START))signatures.set(row.signature,row);}
  const cursor=page.at(-1).signature;if(!cursor||cursor===before)throw Error("history cursor did not advance");before=cursor;if(page.some(x=>Number.isFinite(x.blockTime)&&x.blockTime<START)){historyEnded=true;break;}
 }}catch(e){failures.push("history: "+e.message);}
 // Known prior receipts are checked first, independent of address-history retention.
 const list=[...new Set([...SEEDS,...signatures.keys()])],transactions=[],missing=[];
 for(let i=0;i<list.length&&calls<maxCalls;i+=concurrency){
  await Promise.all(list.slice(i,i+concurrency).map(async signature=>{try{
   const tx=await rpc("getTransaction",[signature,{commitment:"finalized",encoding:"jsonParsed",maxSupportedTransactionVersion:0}]);
   if(!tx){missing.push(signature);return;}const item=classify(tx,signature,cutoff);if(item)transactions.push(item);
  }catch(e){missing.push(signature);if(failures.length<30)failures.push("transaction: "+e.message);}}));
  if(i%400===0)console.log("DARDO_EVIDENCE_PROGRESS",i,transactions.length,calls);
  if(failures.length>=30)break;
 }
 transactions.sort((a,b)=>a.slot-b.slot||a.signature.localeCompare(b.signature));
 const categories={trading:0,oracle:0,keeper:0,protocol:0,other:0};for(const t of transactions)categories[t.category]++;
 const coverage="Minimum verified successful finalized transactions for the known program ID since "+new Date(START*1000).toISOString()+". Program-address history "+(historyEnded?"reached time boundary or provider end":"bounded/incomplete")+". Loader buffers without an explicit program-account reference, unavailable receipts and unknown historical deployments are excluded. Keeper category requires a settlement instruction and the documented keeper signer; other permissionless settlement is classified separately, not proof of liquidation outcome.";
 const report={schema:1,cluster:"devnet",programIds:[PROGRAM],snapshotUtc,cutoffSlot:cutoff,coverage,mode:"rpc-snapshot",categories,total:transactions.length,transactions,diagnostics:{calls,pages,listed:signatures.size,candidates:list.length,missing:missing.length,historyEnded,failures,allHistoricalSeedsRecovered:SEEDS.every(s=>transactions.some(t=>t.signature===s))}};
 const csv=["signature,slot,blockTime,category,result,explorer",...transactions.map(t=>[t.signature,t.slot,t.blockTime,t.category,t.result,t.explorer].join(","))].join("\n")+"\n";
 await writeFile(resolve(out,"devnet-evidence.json"),JSON.stringify(report,null,2)+"\n");await writeFile(resolve(out,"devnet-evidence.csv"),csv);
 await writeFile(resolve(out,"devnet-evidence.md"),"# Dardo finalized Devnet evidence\n\nAs of "+snapshotUtc+"; slot "+cutoff+".\n\n"+coverage+"\n\nTotal: "+report.total+"\n\n"+Object.entries(categories).map(([k,v])=>"- "+k+": "+v).join("\n")+"\n\nSee JSON and CSV for signatures and limitations.\n");
 console.log("DARDO_EVIDENCE_RESULT "+JSON.stringify({...report,transactions:undefined}));
 if(!report.diagnostics.allHistoricalSeedsRecovered||report.total<5)console.log("DARDO_EVIDENCE_REVIEW_REQUIRED: historical seeds unavailable; preserve prior manifest, do not promote automatically.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error("DARDO_EVIDENCE_BLOCKED: "+e.message);process.exitCode=1;});
