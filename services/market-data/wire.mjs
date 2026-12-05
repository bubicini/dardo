import { utils } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { AMM, PUMP, WSOL, TOKEN, TOKEN_2022, associatedToken, canonicalPool, MIGRATION_LAYOUTS } from "../live/pumpswap.mjs";

export const TROLL = "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";
export const TROLL_MIGRATION = "3LcJn6WuBNwYHyjx6AzntY15q4gKd6ou8qdVRJGLRAhbr4Lrm8AkGJUKiB2hPXUwDNa7EcRuLQJLzn4izxy6H2kJ";
export const INTERVALS = Object.freeze({ "1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1D": 86400 });
export const IDL_REVISION = "e244b35ba70864c029411e81ed1bbd4dee4d2926";
const reconciledRevision = {
  slot: 471854493,
  payloadSha: "c75b6c042e6111965915ebafaba02fd4b241ff508326f6d7c83873910bba1722",
};
// Wire constants reviewed against Pump's public IDL at IDL_REVISION.
const eventTags = { buy: Buffer.from([103,244,82,31,44,245,119,119]), sell: Buffer.from([62,47,55,10,165,3,220,42]) };
const eventCpi = Buffer.from("e445a52e51cb9a1d", "hex");
const eventAuthority = PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], AMM)[0].toBase58();
const optionalTail = new Set([0, 16, 32, 48, 49, 57, 73, 81]);
const metadataProgram = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const amm = AMM.toBase58();
const wsol = WSOL.toBase58();
const tokenProgram = TOKEN.toBase58();
const tagFor = name => createHash("sha256").update(`global:${name}`).digest("hex").slice(0, 16);
const trades = new Map(["buy", "buy_exact_quote_in", "sell", "buy_v2", "buy_exact_quote_in_v2", "sell_v2"]
  .map(name => [tagFor(name), { name, buy: name.startsWith("buy"), exactIn: name.startsWith("buy_exact"),
    retained: name.endsWith("_v2") }]));
const tokenPrograms = new Set([tokenProgram, String(TOKEN_2022)]);
const zeroKey = "11111111111111111111111111111111";
const ceilFee = (amount, bps) => (amount * bps + 9999n) / 10000n;
const keyAt = (data, offset) => new PublicKey(data.subarray(offset, offset + 32)).toBase58();
const multiHop = tagFor("multi_hop_swap");
const boostBuy = tagFor("boost_buy_and_burn");
const boostEvent = Buffer.from("3f451c16305cc2b9", "hex");
// Candidate-only parser for the exact new observed executable. IDL field
// order is from e244b35; actual receipts must independently reconcile.
function candidateStandardAmm(revision,slot) {
  return revision?.program===amm && revision.idl===IDL_REVISION &&
    revision.slot===477469907 && revision.payloadSha==="f805e0e4f4af4113e4b131b845de63d4c3562c0c7dc26a7d92b1717253e2f47e" && slot>=revision.slot;
}
function reviewedAmm(revision, slot) {
  return revision?.program === amm && revision.idl === IDL_REVISION &&
    revision.slot === reconciledRevision.slot && revision.payloadSha === reconciledRevision.payloadSha && slot >= revision.slot;
}
const nonSwaps = new Set(["create_pool", "deposit", "withdraw", "extend_account", "migrate_pool_coin_creator", "set_coin_creator",
  "admin_cto_pool", "toggle_boost", "toggle_cashback_enabled", "toggle_mayhem_mode", "sweep_creator_fee", "sweep_protocol_fee"].map(tagFor));

export function assert(condition, code) {
  if (!condition) throw new Error(code);
}
export function asAddress(value) {
  try {
    if (typeof value === "string" && value.length <= 44 && new PublicKey(value).toBase58() === value) return value;
  } catch { /* Invalid base58. */ }
  return null;
}

export function walk(tx) {
  assert(tx?.meta && !tx.meta.err && Array.isArray(tx.meta.innerInstructions), "unsupported-receipt");
  assert(tx.version === undefined || ["legacy", 0, 1].includes(tx.version), "unsupported-transaction-version");
  const staticKeys = tx.transaction.message.accountKeys;
  const loaded = [...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
  assert(!loaded.length || tx.version === 0 || tx.version === undefined, "unsupported-transaction-lookup");
  const keys = [...staticKeys, ...loaded];
  const unpack = ix => {
    assert(keys[ix.programIdIndex] && Array.isArray(ix.accounts) && ix.accounts.every(i => keys[i]), "invalid-instruction-index");
    return { program: keys[ix.programIdIndex], accounts: ix.accounts.map(i => keys[i]), indices: ix.accounts,
      data: Buffer.from(utils.bytes.bs58.decode(ix.data)), depth: ix.stackHeight };
  };
  const children = new Map(tx.meta.innerInstructions.map(group => [group.index, group.instructions]));
  return tx.transaction.message.instructions.flatMap((ix, outer) => [
    { ...unpack(ix), outer, inner: -1, depth: 1 },
    ...(children.get(outer) ?? []).map((child, inner) => ({ ...unpack(child), outer, inner })),
  ]);
}

export function migrationProof(tx, signature) {
  if (tx?.meta?.err) return [];
  assert(tx?.transaction?.signatures?.[0] === signature && Number.isSafeInteger(tx.slot) &&
    Number.isSafeInteger(tx.blockTime) && tx.blockTime > 0, "invalid-migration-receipt");
  return walk(tx).flatMap(ix => {
    if (ix.program !== PUMP.toBase58()) return [];
    const layout = MIGRATION_LAYOUTS.find(item => ix.data.subarray(0, 8).toString("hex") === item.tag);
    if (!layout || ix.accounts[layout.amm] !== amm || ix.accounts[layout.quote] !== wsol) return [];
    if (!asAddress(ix.accounts[layout.mint]) || ix.accounts[layout.mint] === wsol) return [];
    const expected = canonicalPool(new PublicKey(ix.accounts[layout.mint]));
    const index = ix.indices[layout.pool];
    if (ix.accounts[layout.pool] !== expected.pool.toBase58() || tx.meta.preBalances[index] !== 0 ||
        !(tx.meta.postBalances[index] > 0)) return [];
    return [{ mint: expected.base.toBase58(), pool: expected.pool.toBase58(), signature, slot: tx.slot, time: tx.blockTime }];
  });
}

function reconciledAmounts(payload, tail, target) {
  const { parent, trade, decimals } = target;
  const { accounts, data } = parent;
  const { buy, exactIn, retained } = trade;
  const [pool, user, userBase, userQuote, poolBase, poolQuote] = [0, 1, 5, 6, 7, 8].map(i => accounts[i]);
  const tokenIndex = retained ? 9 : 11;
  assert(retained ? accounts.length === 17 : accounts.length >= (target.historicalObservation ? 17 : buy ? 23 : 21), "unsupported-swap-accounts");
  if(target.historicalObservation&&!retained)assert(accounts[15]===eventAuthority&&accounts[16]===amm,"historical-swap-account-layout");
  // The reviewed AMM revision also accepted a 24-byte legacy exact-input
  // invocation (finalized slot 477338976). Other lengths remain unsupported.
  const exactLegacyWithoutFlag = (exactIn||target.historicalObservation) && !retained && data.length === 24;
  // Two finalized TROLL buys at slots 477869588 and 477863926 use the
  // exact 26-byte observed suffix 01 01. Only historical display may accept
  // this wire shape; all identity, fee and CPI proofs below remain mandatory.
  const observedDoubleFlag = target.historicalObservation && trade.name === "buy" &&
    data.length === 26 && data[24] === 1 && data[25] === 1 &&
    payload.length - tail === 89 && payload[352] === 1;
  assert(exactLegacyWithoutFlag || observedDoubleFlag || (data.length === (buy && !retained ? 25 : 24) &&
    (!buy || retained || data[24] <= 1)), "unsupported-swap-arguments");
  const base = payload.readBigUInt64LE(8);
  const eventQuote = payload.readBigUInt64LE(56);
  const eventVault = payload.readBigUInt64LE(96);
  const eventUser = payload.readBigUInt64LE(104);
  const arg1 = data.readBigUInt64LE(8), arg2 = data.readBigUInt64LE(16);
  const gross = exactIn ? eventUser : eventQuote;
  let userAmount = exactIn ? eventQuote : eventUser;
  const [lpBps, protocolBps, creatorBps] = [64, 80, 336].map(offset => payload.readBigUInt64LE(offset));
  const [lp, protocol, eventCreator] = [72, 88, 344].map(offset => payload.readBigUInt64LE(offset));
  const extra = payload.length - tail;
  const buyback = extra >= 32 ? payload.readBigUInt64LE(tail + 24) : 0n;
  const cashback = extra >= 16 ? payload.readBigUInt64LE(tail + 8) : 0n;
  const holder = extra >= 73 ? payload.readBigUInt64LE(tail + 65) : 0n;
  const cashbackBps=extra>=16?payload.readBigUInt64LE(tail):0n,holderBps=extra>=73?payload.readBigUInt64LE(tail+57):0n;
  // Official cashback routes the creator fee to the user's accumulator.
  // Holder rewards report the same creator fee, not an additional fee.
  assert((cashback===0n&&holder===0n)||target.historicalObservation,"unsupported-swap-fee-mode");
  assert(!holder||(holder===eventCreator&&holderBps===creatorBps&&cashback===0n),"unsupported-swap-fee-mode");
  assert(!cashback||(!retained&&holder===0n&&cashbackBps>0n&&
    (eventCreator===0n||eventCreator===cashback&&creatorBps===cashbackBps)),"unsupported-swap-fee-mode");
  const creator=cashback||eventCreator;
  // Finalized slot 477513439: retained exact-input budget is one lamport
  // larger than total actual CPI spend. Keep the exact CPI/fee identities;
  // only historical display accepts the one-lamport unused budget.
  if(target.historicalObservation&&retained&&exactIn&&eventQuote===arg1&&
     eventQuote===gross+lp+protocol+creator+1n)userAmount=eventQuote-1n;
  assert(new Set([userBase, userQuote, poolBase, poolQuote]).size === 4 &&
    keyAt(payload, 176) === userBase && keyAt(payload, 208) === userQuote, "swap-cpi-account-mismatch");

  const expected = new Map();
  const leg = (from, to, signer, isBase, amount) => {
    if (!amount) return;
    assert(amount > 0n && from && to && from !== to, "swap-cpi-amount-mismatch");
    const key = [from, to, signer, isBase ? accounts[tokenIndex] : tokenProgram].join(":");
    assert(!expected.has(key), "ambiguous-swap-cpi");
    expected.set(key, { isBase, amount });
  };
  const poolAmount = buy
    ? gross + lp + (retained ? protocol + creator - buyback : 0n)
    : userAmount;
  leg(buy ? poolBase : userBase, buy ? userBase : poolBase, buy ? pool : user, true, base);
  leg(buy ? userQuote : poolQuote, buy ? poolQuote : userQuote, buy ? user : pool, false, poolAmount);

  const feeLeg = (to, amount) => leg(buy ? userQuote : poolQuote, to, buy ? user : pool, false, amount);
  if (retained) {
    assert(keyAt(payload, 240) === zeroKey && keyAt(payload, 272) === zeroKey, "swap-fee-model-mismatch");
    feeLeg(accounts[14], buyback);
  } else {
    assert(keyAt(payload, 240) === accounts[9] && keyAt(payload, 272) === accounts[10], "swap-fee-model-mismatch");
    if (protocol > buyback) {
      assert(String(associatedToken(new PublicKey(accounts[9]), WSOL)) === accounts[10], "swap-fee-account-mismatch");
      feeLeg(accounts[10], protocol - buyback);
    }
    if(cashback>0n){
      const accumulator=PublicKey.findProgramAddressSync([Buffer.from("user_volume_accumulator"),new PublicKey(user).toBuffer()],AMM)[0];
      const ata=String(associatedToken(accumulator,WSOL));
      assert(accounts.includes(ata),"swap-cashback-account-mismatch");feeLeg(ata,cashback);
    }else if (creator > 0n) {
      const creatorAuthority = PublicKey.findProgramAddressSync(
        [Buffer.from("creator_vault"), new PublicKey(keyAt(payload, 304)).toBuffer()], AMM)[0];
      assert(String(creatorAuthority) === accounts[18] &&
        String(associatedToken(creatorAuthority, WSOL)) === accounts[17], "swap-fee-account-mismatch");
      feeLeg(accounts[17], creator);
    }
    if (buyback > 0n) {
      const [wallet, ata] = accounts.slice(-2);
      assert(String(associatedToken(new PublicKey(wallet), WSOL)) === ata, "swap-fee-account-mismatch");
      feeLeg(ata, buyback);
    }
  }

  const touched = ix => [poolBase, poolQuote, userBase, userQuote].some(account => ix.accounts.includes(account));
  assert(!target.nestedTokenCalls.some(touched), "ambiguous-swap-cpi");
  for (const ix of target.tokenCalls) {
    if (!touched(ix)) continue;
    const checked = ix.data[0] === 12;
    const [from, to, signer] = [ix.accounts[0], ix.accounts[checked ? 2 : 1], ix.accounts[checked ? 3 : 2]];
    assert((ix.data[0] === 3 || checked) && ix.data.length === (checked ? 10 : 9) &&
      ix.accounts.length === (checked ? 4 : 3), "unsupported-swap-token-cpi");
    const match = expected.get([from, to, signer, ix.program].join(":"));
    assert(match, "swap-cpi-amount-mismatch");
    if (checked) assert(ix.accounts[1] === accounts[match.isBase ? 3 : 4] &&
      ix.data[9] === (match.isBase ? decimals : 9), "swap-cpi-mint-mismatch");
    const amount = ix.data.readBigUInt64LE(1);
    assert(amount > 0n && amount <= match.amount, "swap-cpi-amount-mismatch");
    match.amount -= amount;
  }

  // SDK 2.1.0 exactQuoteInFees rounds fees against the floor-divided budget
  // before shaving any rounding excess from the net used for the swap.
  // The SDK applies a zero creator rate for the default coin creator.
  const creatorRate = cashback>0n?cashbackBps:keyAt(payload, 304) === zeroKey ? 0n : creatorBps;
  const totalBps = lpBps + protocolBps + creatorRate;
  const feeBasis = exactIn ? arg1 * 10000n / (10000n + totalBps) : gross;
  const feeTotal = lp + protocol + creator;
  const excess = feeBasis + feeTotal > arg1 ? feeBasis + feeTotal - arg1 : 0n;
  assert(gross > 0n && base > 0n && userAmount > 0n && buyback <= protocol && totalBps < 10000n &&
    lp === ceilFee(feeBasis, lpBps) && protocol === ceilFee(feeBasis, protocolBps) && creator === ceilFee(feeBasis, creatorRate) &&
    eventVault === (buy ? gross + lp : gross - lp) &&
    userAmount === (buy ? gross + feeTotal : gross - feeTotal) &&
    (exactIn ? gross === feeBasis - excess && userAmount <= arg1 && base >= arg2 :
      base === arg1 && (buy ? userAmount <= arg2 : userAmount >= arg2)) &&
    [...expected.values()].every(row => row.amount === 0n), "swap-cpi-amount-mismatch");
  const vaultQuote = buy ? poolAmount :
    retained ? userAmount + buyback : eventVault;
  return { base, quote: gross, instruction: trade.name, userQuote: String(userAmount),
    vaultQuote: String(vaultQuote), buyback: String(buyback) };
}

// Display-only proof for the native SOL hop of a documented pool-to-pool
// multi-hop route. No event-only admission; the exact SPL movements must match.
function reconciledMultiAmounts(payload,tail,market,target,side){
 const {parent}=target,{accounts,data}=parent,buy=side==="buy";
 assert(data.length===24&&accounts.length>=21&&(accounts.length-16)%5===0&&target.events.length===1&&!target.ambiguous,"unsupported-hop-layout");
 const hops=[];for(let i=16;i<accounts.length;i+=5)hops.push(accounts.slice(i,i+5));
 assert(new Set(hops.map(h=>h[2])).size===hops.length,"unsupported-hop-layout");
 const pos=buy?0:hops.length-1,h=hops[pos];
 assert(h[0]===market.mint&&h[1]===wsol&&h[2]===market.pool&&payload.length-tail===89,"unsupported-hop-layout");
 assert(accounts[3]===String(canonicalPool(new PublicKey(market.mint),new PublicKey(market.tokenProgram??tokenProgram)).global)&&accounts[7]===tokenProgram,"historical-swap-account-layout");
 const user=accounts[0],quoteAccount=accounts[buy?1:2],pool=h[2],baseVault=h[3],quoteVault=h[4],baseProgram=market.tokenProgram??tokenProgram;
 const neighbor=hops.length===1?null:hops[buy?1:pos-1];
 if(neighbor)assert(neighbor[1]===market.mint,"unsupported-hop-layout");
 const peer=neighbor?neighbor[4]:accounts[buy?2:1],peerSigner=neighbor?neighbor[2]:user;
 const base=payload.readBigUInt64LE(8),a=payload.readBigUInt64LE(56),b=payload.readBigUInt64LE(104),eventVault=payload.readBigUInt64LE(96);
 const lp=payload.readBigUInt64LE(72),protocol=payload.readBigUInt64LE(88),creator=payload.readBigUInt64LE(344),buyback=payload.readBigUInt64LE(tail+24);
 const holder=payload.readBigUInt64LE(tail+65),cashback=payload.readBigUInt64LE(tail+8);
 assert(base>0n&&buyback<=protocol&&cashback===0n&&(!holder||holder===creator)&&(!neighbor||lp===0n&&creator===0n),"unsupported-swap-fee-mode");
 const fee=lp+protocol+creator,candidates=[];
 for(const [gross,userAmount] of [[a,b],[b,a]]){
  if(gross<=0n||userAmount<=0n||eventVault!==(buy?gross+lp:gross-lp)||userAmount!==(buy?gross+fee:gross-fee))continue;
  if(buy&&userAmount>data.readBigUInt64LE(8)||!buy&&userAmount<data.readBigUInt64LE(16))continue;
  const expected=new Map(),key=(from,to,signer,program)=>[from,to,signer,program].join(":");
  const leg=(from,to,signer,program,amount,mint,decimals)=>{
   if(amount<=0n)return;
   const k=key(from,to,signer,program);assert(!expected.has(k),"ambiguous-swap-cpi");
   expected.set(k,{amount,mint,decimals});
  };
  // Finalized slot 477611622: two-hop SOL buy deposits the entire
  // input into the pool; buyback is subsequently paid by the pool PDA.
  // Restrict this alternative to the exact economic shape observed.
  const poolPaidBuyback=buy&&hops.length===2&&neighbor&&lp===0n&&creator===0n&&
   a===userAmount&&b===gross&&userAmount===data.readBigUInt64LE(8)&&
   eventVault===gross&&protocol>0n&&buyback>0n&&
   payload.readBigUInt64LE(64)===0n&&payload.readBigUInt64LE(336)===0n&&
   payload.readBigUInt64LE(80)>0n&&payload.readBigUInt64LE(80)<10000n&&
   protocol===ceilFee(gross,payload.readBigUInt64LE(80))&&
   payload.readBigUInt64LE(tail+16)===5000n&&buyback===protocol*5000n/10000n&&
   keyAt(payload,176)===zeroKey&&keyAt(payload,208)===quoteAccount&&
   keyAt(payload,240)===zeroKey&&keyAt(payload,272)===zeroKey;
  leg(buy?baseVault:peer,buy?peer:baseVault,buy?pool:peerSigner,baseProgram,base,market.mint,market.decimals);
  leg(buy?quoteAccount:quoteVault,buy?quoteVault:quoteAccount,buy?user:pool,tokenProgram,buy?(poolPaidBuyback?userAmount:userAmount-buyback):userAmount,wsol,9);
  leg(poolPaidBuyback?quoteVault:buy?quoteAccount:quoteVault,accounts[6],poolPaidBuyback?pool:buy?user:pool,tokenProgram,buyback,wsol,9);
  const touches=ix=>[baseVault,quoteVault,quoteAccount].some(x=>ix.accounts.includes(x));
  const nested=target.nestedTokenCalls.filter(touches);
  // Finalized slot 477119354: the preceding Pump hop transfers the exact
  // base amount into the native pool through its own checked SPL CPI.
  // Only this direct child, pinned observed Pump instruction/account shape,
  // is permitted; every movement still consumes the expected leg exactly.
  const pumpFundedSell=!buy&&target.historicalObservation&&hops.length===2&&neighbor&&nested.length===1&&(()=>{
    const ix=nested[0],p=ix.nestedParent;
    return p?.program===String(PUMP)&&p.depth===parent.depth+1&&ix.depth===p.depth+1&&
      p.data.length===21&&p.data.subarray(0,8).toString("hex")==="e19a7516d756f667"&&p.data.readBigUInt64LE(8)===data.readBigUInt64LE(8)&&
      p.accounts.length===18&&p.accounts[3]===user&&neighbor.every((key,i)=>p.accounts[13+i]===key)&&
      ix.program===baseProgram&&ix.data.length===10&&ix.data[0]===12&&ix.data[9]===market.decimals&&
      ix.accounts.length===4&&ix.accounts[0]===peer&&ix.accounts[1]===market.mint&&ix.accounts[2]===baseVault&&ix.accounts[3]===peerSigner&&ix.data.readBigUInt64LE(1)===base;
  })();
  if(nested.length&&!pumpFundedSell)continue;
  let ok=true;
  for(const ix of [...target.tokenCalls,...(pumpFundedSell?nested:[])]){
   if(!touches(ix))continue;
   const checked=ix.data[0]===12;
   if(!(checked||ix.data[0]===3)||ix.data.length!==(checked?10:9)||ix.accounts.length!==(checked?4:3)){ok=false;break;}
   const match=expected.get(key(ix.accounts[0],ix.accounts[checked?2:1],ix.accounts[checked?3:2],ix.program));
   if(!match||checked&&(ix.accounts[1]!==match.mint||ix.data[9]!==match.decimals)){ok=false;break;}
   const n=ix.data.readBigUInt64LE(1);if(!n||n>match.amount){ok=false;break;}match.amount-=n;
  }
  if(ok&&[...expected.values()].every(x=>x.amount===0n)&&!candidates.some(x=>x.quote===gross))candidates.push({base,quote:gross,instruction:"multi_hop_swap",userQuote:String(userAmount),vaultQuote:String(buy?userAmount-buyback:userAmount+buyback),buyback:String(buyback)});
 }
 assert(candidates.length===1,"swap-cpi-amount-mismatch");
 return candidates[0];
}

function swapEvent(payload, side, market, user, target, receiptSlot, revision) {
  // Pump public IDLs df5013e (2025-04) and 224aad7 (2025-07):
  // original 304-byte event, then 352 bytes with creator fee fields.
  const early=target.historicalObservation&&(payload.length===304||payload.length===352)&&!target.multi;
  if(early){
    assert(target.trade&&!target.trade.retained&&!target.trade.exactIn&&target.parent.data.length===24,"unsupported-historical-event-layout");
    if(payload.length===304)payload=Buffer.concat([payload,Buffer.alloc(48)]);
  }
  assert(payload.length >= 352, "short-swap-event");
  const key = i => new PublicKey(payload.subarray(i, i + 32)).toBase58();
  assert(key(112) === market.pool && key(144) === user, "swap-event-identity");
  let tail = 352;
  let name;
  if (side === "buy"&&!early) {
    assert(payload.length >= 397 && payload[352] <= 1, "unsupported-buy-layout");
    const size = payload.readUInt32LE(393);
    assert(size > 0 && size <= 32 && 397 + size <= payload.length, "unsupported-buy-layout");
    name = payload.toString("utf8", 397, 397 + size);
    assert(name === (target.multi ? "multi_hop_swap" : target.trade.name), "unsupported-buy-event");
    tail = 397 + size;
  }
  const extra = payload.length - tail;
  const candidate = candidateStandardAmm(revision,receiptSlot);
  let virtualEvidence;
  // The new revision is not allowed to fall back to unproved event fields.
  // Standard zero-virtual/no-holder/no-cashback swaps only, exact IDL tail.
  if(candidate) {
    assert((!target.multi||target.historicalObservation)&&extra===89,"unsupported-event-layout");
    const feeMode={virtual:String((payload.readBigInt64LE(tail+40)<<64n)|payload.readBigUInt64LE(tail+32)),
      cashbackBps:String(payload.readBigUInt64LE(tail)),cashback:String(payload.readBigUInt64LE(tail+8)),
      holderBps:String(payload.readBigUInt64LE(tail+57)),holder:String(payload.readBigUInt64LE(tail+65)),
      creatorUnclaimed:String(payload.readBigUInt64LE(tail+81)),boost:payload[tail+48]};
    if((feeMode.virtual!=="0"&&!(target.historicalObservation||target.virtualObservation&&BigInt(feeMode.virtual)>0n))||(!target.historicalObservation&&(feeMode.cashbackBps!=="0"||feeMode.cashback!=="0"||feeMode.holderBps!=="0"||feeMode.holder!=="0"))||feeMode.boost>1){
      const error=new Error("unsupported-swap-fee-mode");error.feeMode=feeMode;throw error;
    }
    if(feeMode.virtual!=="0") virtualEvidence={virtualQuote:feeMode.virtual,eventBaseReserve:String(payload.readBigUInt64LE(40)),eventQuoteReserve:String(payload.readBigUInt64LE(48)),canBoost:feeMode.boost};
  }
  const reviewed = reviewedAmm(revision, receiptSlot);
  // Historical display is deliberately independent of the deployed execution revision.
  // The exact known event and SPL CPI amounts must still reconcile; no event-only fallback.
  const reconciled = ((reviewed || candidate || target.historicalObservation) && !target.multi)||(target.multi&&target.historicalObservation);
  assert(optionalTail.has(extra) || (extra === 89 && reconciled), "unsupported-event-layout");
  let base = payload.readBigUInt64LE(8), quote = payload.readBigUInt64LE(56), evidence;
  if (reconciled) {
    assert(!target.ambiguous, "ambiguous-swap-cpi");
    try { evidence = target.multi?reconciledMultiAmounts(payload,tail,market,target,side):reconciledAmounts(payload, tail, target); }
    catch (error) {
      error.swapInstruction = target.trade?.name??"multi_hop_swap";
      error.amountProof = Object.fromEntries([["base", 8], ["eventQuote", 56], ["lpFee", 72], ["protocolFee", 88],
        ["eventVault", 96], ["eventUser", 104], ["creatorFee", 344],
        ...(extra >= 32 ? [["buyback", tail + 24]] : [])].map(([field, offset]) => [field, String(payload.readBigUInt64LE(offset))]));
      throw error;
    }
    ({ base, quote } = evidence);
  }
  assert(base > 0n && quote > 0n, "zero-swap");
  const price = quote * 10n ** BigInt(9 + market.decimals) / base;
  assert(price > 0n, "swap-below-price-resolution");
  return { base: String(base), quote: String(quote), price: String(price), side,
    ...(candidate && { candidateRevision: true }),
    ...(target.historicalObservation && { historicalObservation:true, observationOnly:true }),
    ...(virtualEvidence && { virtualEvidence, observationOnly:true }),
    ...(evidence && { amountProof: "spl-cpi", instruction: evidence.instruction,
      userQuote: evidence.userQuote, vaultQuote: evidence.vaultQuote, buyback: evidence.buyback }) };
}

// A boost spends program-controlled WSOL and burns base tokens in the pool.
// It is one real economic buy, not two trades (BuyEvent + BoostBuyAndBurnEvent).
// Only this pinned, observed CPI layout is supported; never use it for signed oracle admission.
function decodeBoost(target, market, receiptSlot, revision) {
  assert(reviewedAmm(revision, receiptSlot)||target.historicalObservation, "unsupported-boost-revision");
  assert(!target.ambiguous && target.nestedTokenCalls.length === 0, "ambiguous-boost-cpi");
  assert(target.events.length === 1 && target.boostEvents.length === 1, "missing-boost-event");
  const { accounts, data } = target.parent;
  const [pool, authority, , mint, , poolBase, poolQuote, vaultAuthority, boostVault, baseProgram] = accounts;
  const event = target.boostEvents[0].data.subarray(16);
  const buy = target.events[0].data.subarray(16);
  assert(event.length === 200 && buy.length === 504, "unsupported-boost-event-layout");
  const nameLength = buy.readUInt32LE(393);
  // Finalized receipt 3gT6w4Xj... at slot 477364763: this parent emits
  // a conventional exact-input BuyEvent plus its dedicated boost event.
  // The parent, paired event and two CPI legs establish the boost identity.
  assert(nameLength === 18 && buy.toString("utf8", 397, 415) === "buy_exact_quote_in", "unsupported-boost-buy-event");
  assert(keyAt(event, 8) === mint && keyAt(event, 72) === pool && keyAt(event, 104) === authority &&
    keyAt(buy, 112) === pool && event.readBigInt64LE(0) > 0n &&
    buy.readBigInt64LE(0) === event.readBigInt64LE(0), "boost-event-identity");
  const requested = event.readBigUInt64LE(136), quote = event.readBigUInt64LE(144), base = event.readBigUInt64LE(152);
  assert(requested === data.readBigUInt64LE(8) && quote > 0n && quote <= requested &&
    base > 0n && base >= data.readBigUInt64LE(16) &&
    buy.readBigUInt64LE(8) === base && buy.readBigUInt64LE(56) === quote &&
    // The paired boost event and actual WSOL CPI establish the spend; the
    // legacy BuyEvent user/vault fields are not a proof of user funding.
    [72,88,344,415+8,415+24,415+65].every(offset => buy.readBigUInt64LE(offset) === 0n),
    "boost-event-amount-mismatch");
  // Both economic movements must be direct children of this invocation.
  // A drained native boost vault may also be closed, which refunds rent
  // without changing either pool reserve. No other extra token CPI is allowed.
  const transfers = target.tokenCalls.filter(ix => ix.program === tokenProgram && ix.data[0] === 12);
  const burns = target.tokenCalls.filter(ix => ix.program === baseProgram && ix.data[0] === 8);
  assert(transfers.length === 1 && burns.length === 1, "unsupported-boost-token-cpi");
  const [transfer] = transfers, [burn] = burns;
  const extra = target.tokenCalls.filter(ix => ix !== transfer && ix !== burn);
  const protectedAccounts = new Set([pool, mint, wsol, poolBase, poolQuote, boostVault]);
  assert(extra.length <= 1 && extra.every(ix =>
    ix.program === tokenProgram && ix.data.length === 1 && ix.data[0] === 9 &&
    ix.accounts.length === 3 && ix.accounts[0] === boostVault &&
    ix.accounts[2] === vaultAuthority && !protectedAccounts.has(ix.accounts[1]) &&
    event.readBigUInt64LE(192) === 0n && ix.inner > transfer.inner && ix.inner > burn.inner),
    "unsupported-boost-token-cpi");
  const sameAccounts = (ix, expected) => ix?.accounts.length === expected.length &&
    expected.every((account, i) => ix.accounts[i] === account);
  assert(transfer?.data.length === 10 && transfer.data[9] === 9 &&
    sameAccounts(transfer, [boostVault, wsol, poolQuote, vaultAuthority]) &&
    burn?.data.length === 9 && sameAccounts(burn, [poolBase, mint, pool]),
    "boost-cpi-account-mismatch");
  assert(transfer.data.readBigUInt64LE(1) === quote && burn.data.readBigUInt64LE(1) === base,
    "boost-cpi-amount-mismatch");
  const price = quote * 10n ** BigInt(9 + market.decimals) / base;
  assert(price > 0n, "swap-below-price-resolution");
  return { base: String(base), quote: String(quote), price: String(price), side: "buy",
    instruction: "boost_buy_and_burn", amountProof: "spl-cpi-burn", kind: "boost-buy-burn",
    fundingSource: "boost-vault", vaultQuote: String(quote), buyback: "0",
    ...(target.historicalObservation&&{historicalObservation:true,observationOnly:true}),
    ...(extra.length && { boostVaultClosed: true }) };
}

export function decodeSwaps(tx, signature, market, order, revision, { virtualObservation = false, historicalObservation = false } = {}) {
  if (tx?.meta?.err) return [];
  assert(tx?.transaction?.signatures?.[0] === signature && Number.isSafeInteger(tx?.slot) &&
    Number.isSafeInteger(tx.blockTime) && tx.blockTime > 0 && Number.isSafeInteger(order) && order >= 0, "invalid-swap-receipt");
  assert(Number.isInteger(market.decimals) && market.decimals >= 0 && market.decimals <= 9, "unsupported-decimals");
  const baseProgram = market.tokenProgram ?? tokenProgram;
  assert(tokenPrograms.has(baseProgram), "unknown-market-token-program");
  const expected = canonicalPool(new PublicKey(market.mint), new PublicKey(baseProgram));
  assert(expected.pool.toBase58() === market.pool, "noncanonical-market");
  const stack = new Map();
  const swaps = new Map();
  const ambiguous = new Set();
  for (const ix of walk(tx)) {
    if (ix.inner === -1) stack.clear();
    if (!Number.isSafeInteger(ix.depth) || ix.depth < 1 || ix.depth > 16) {
      if (ix.program === amm && (ix.accounts.includes(market.pool) || ix.data.subarray(0, 8).equals(eventCpi)))
        throw new Error("missing-swap-stack-height");
      if (tokenPrograms.has(ix.program)) ambiguous.add(ix.outer);
      continue;
    }
    const parent = stack.get(ix.depth - 1);
    for (const level of stack.keys()) if (level >= ix.depth) stack.delete(level);
    stack.set(ix.depth, ix);
    if (tokenPrograms.has(ix.program)) for (const invocation of stack.values()) {
      const target = swaps.get(invocation);
      if (target && (!target.multi||target.historicalObservation)) (invocation === parent ? target.tokenCalls : target.nestedTokenCalls).push(invocation===parent?ix:{...ix,nestedParent:parent});
    }
    if (ix.program !== amm) continue;
    if (ix.data.subarray(0, 8).equals(eventCpi)) {
      const tag = ix.data.subarray(8, 16);
      if (tag.equals(boostEvent)) {
        // The pool field is at byte 72 of this event payload.
        assert(ix.data.length >= 120, "short-boost-event");
        if (keyAt(ix.data, 16 + 72) !== market.pool) continue;
        const target = swaps.get(parent);
        assert(target?.boost && ix.accounts.length === 1 && ix.accounts[0] === eventAuthority &&
          target.boostEvents.length === 0, "unmatched-boost-event");
        target.boostEvents.push(ix);
        continue;
      }
      const side = Object.keys(eventTags).find(kind => eventTags[kind].equals(tag));
      if (!side) continue;
      assert(ix.data.length >= 160, "short-swap-event");
      const pool = new PublicKey(ix.data.subarray(128, 160)).toBase58();
      if (pool !== market.pool) continue;
      const target = swaps.get(parent);
      assert(target && (!target.side || target.side === side) && (target.multi || !target.events.length) &&
        ix.accounts[0] === eventAuthority, "unmatched-swap-event");
      target.events.push(ix);
      continue;
    }
    const tag = ix.data.subarray(0, 8).toString("hex");
    const trade = trades.get(tag);
    if (tag === multiHop && ix.accounts.includes(market.pool)) {
      const remaining = ix.accounts.slice(16);
      const hop = [market.mint, wsol, market.pool, expected.baseVault.toBase58(), expected.quoteVault.toBase58()];
      assert(remaining.length % 5 === 0 && remaining.some((_, index) => index % 5 === 0 && hop.every((key, i) => remaining[index + i] === key)),
        "unsupported-hop-layout");
      swaps.set(ix, { multi: true, historicalObservation, virtualObservation, parent:ix, tokenCalls:[],nestedTokenCalls:[],events: [] });
      continue;
    }
    if (ix.accounts[0] !== market.pool) continue;
    if (tag === boostBuy) {
      assert(reviewedAmm(revision, tx.slot)||historicalObservation, "unsupported-boost-revision");
      const vaultAuthority = PublicKey.findProgramAddressSync([Buffer.from("boost_vault"), expected.pool.toBuffer()], AMM)[0];
      assert(ix.data.length === 24 && ix.accounts.length === 13 &&
        ix.accounts[2] === String(expected.global) && ix.accounts[3] === market.mint &&
        ix.accounts[4] === wsol && ix.accounts[5] === String(expected.baseVault) &&
        ix.accounts[6] === String(expected.quoteVault) && ix.accounts[7] === String(vaultAuthority) &&
        ix.accounts[8] === String(associatedToken(vaultAuthority, WSOL)) &&
        ix.accounts[9] === baseProgram && ix.accounts[10] === tokenProgram &&
        ix.accounts[11] === eventAuthority && ix.accounts[12] === amm &&
        new Set([ix.accounts[5], ix.accounts[6], ix.accounts[8]]).size === 3,
        "boost-account-identity");
      swaps.set(ix, { boost: true, historicalObservation, side: "buy", parent: ix, tokenCalls: [], nestedTokenCalls: [], events: [], boostEvents: [] });
      continue;
    }
    assert(trade || nonSwaps.has(tag), "unreviewed-pool-instruction");
    if (!trade) continue;
    const tokenIndex = trade.retained ? 9 : 11;
    assert(ix.accounts[3] === market.mint && ix.accounts[4] === wsol &&
      ix.accounts[7] === expected.baseVault.toBase58() && ix.accounts[8] === expected.quoteVault.toBase58() &&
      ix.accounts[tokenIndex] === baseProgram && ix.accounts[tokenIndex + 1] === tokenProgram, "swap-account-identity");
    swaps.set(ix, { side: trade.buy ? "buy" : "sell", trade, parent: ix, virtualObservation, historicalObservation, decimals: market.decimals, tokenCalls: [], nestedTokenCalls: [], events: [] });
  }
  return [...swaps].flatMap(([parent, swap]) => {
    assert(swap.events.length, "swap-event-missing");
    swap.ambiguous = ambiguous.has(parent.outer);
    if (swap.boost) {
      const event = decodeBoost(swap, market, tx.slot, revision);
      const ix = swap.events[0];
      return [{ ...event, signature, slot: tx.slot, order, time: tx.blockTime, outer: ix.outer, inner: ix.inner }];
    }
    return swap.events.map(ix => {
      const side = ix.data.subarray(8, 16).equals(eventTags.buy) ? "buy" : "sell";
      return { ...swapEvent(ix.data.subarray(16), side, market, parent.accounts[swap.multi ? 0 : 1], swap, tx.slot, revision),
        signature, slot: tx.slot, order, time: tx.blockTime, outer: ix.outer, inner: ix.inner };
    });
  });
}

export function metadataAddress(mint) {
  return PublicKey.findProgramAddressSync([Buffer.from("metadata"), metadataProgram.toBuffer(), new PublicKey(mint).toBuffer()], metadataProgram)[0];
}
export function tokenMetadata(info, mint, embedded) {
  const fallback = { name: mint, symbol: mint.slice(0, 6), metadataSource: "mint" };
  function decode(data, offset, maxSymbol, metadataSource) {
    const field = max => {
      const size = data.readUInt32LE(offset);
      offset += 4;
      assert(size <= max && offset + size <= data.length, "metadata-length");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(data.subarray(offset, offset + size));
      offset += size;
      return text.replace(/\p{C}/gu, "").trim();
    };
    const name = field(32), symbol = field(maxSymbol);
    let metadataUri;
    // Optional URI must not invalidate independently decoded name/symbol.
    try {if(offset+4<=data.length){const uri=field(200);if(/^(https:\/\/|ipfs:\/\/|ar:\/\/)/i.test(uri))metadataUri=uri;}}catch{}
    return name || symbol ? { name: name || fallback.name, symbol: symbol || fallback.symbol, metadataSource, ...(metadataUri?{metadataUri}:{}) } : fallback;
  }
  if (embedded) {
    try {
      const value = decode(embedded, 64, 10, "token-2022");
      if (value.metadataSource !== "mint") return value;
    } catch { /* Presentation metadata is optional. */ }
  }
  if (!info?.owner.equals(metadataProgram) || info.executable) return fallback;
  const data = info.data;
  if (data.length < 73 || data[0] !== 4 || !data.subarray(33, 65).equals(new PublicKey(mint).toBuffer())) return fallback;
  try { return decode(data, 65, 10, "metaplex"); }
  catch { return fallback; }
}
