// Gross-reserve census ONLY. The observed new executable revisions are
// NOT approved pricing/settlement layouts. Never import this into the relay.
import { PublicKey } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { AMM, WSOL, TOKEN } from "../live/pumpswap.mjs";
import { poolHeader,fromMint } from "./inventory.mjs";
import { assert } from "./wire.mjs";
const tag=Buffer.from([241,154,109,4,17,177,109,188]);
const final={commitment:"finalized",encoding:"base64"};
const address=(d,off)=>String(new PublicKey(d.subarray(off,off+32)));
export function grossPair(candidate,pool,vault,slot){
  const h=poolHeader(candidate.pool,pool);
  assert(h.mint===candidate.mint&&h.quoteVault===candidate.quoteVault,"census-identity");
  const d=Buffer.from(vault?.data?.[0]??"","base64");
  assert(vault?.owner===String(TOKEN)&&!vault.executable&&vault.data[1]==="base64"&&d.length===165&&
    address(d,0)===String(WSOL)&&address(d,32)===candidate.pool&&d[108]===1&&
    d.readUInt32LE(72)===0&&d.readUInt32LE(129)===0&&d.readUInt32LE(109)===1,"census-invalid-vault");
  const amount=d.readBigUInt64LE(64),rent=d.readBigUInt64LE(113);
  assert(Number.isSafeInteger(vault.lamports)&&BigInt(vault.lamports)>=amount+rent,"census-unbacked-vault");
  return {...h,slot,grossQuote:String(amount),reviewedPrice:false,executionAuthorized:false};
}
export async function grossPairs(rpc,candidates,floor){
  const rows=[],rejected=[];
  for(let i=0;i<candidates.length;i+=50){
    const chunk=candidates.slice(i,i+50);
    const r=await rpc("getMultipleAccounts",[chunk.flatMap(x=>[x.pool,x.quoteVault]),{...final,minContextSlot:floor}],3);
    assert(Number.isSafeInteger(r?.context?.slot)&&r.context.slot>=floor&&r.value?.length===chunk.length*2,"census-invalid-batch");
    for(let j=0;j<chunk.length;j++)try{rows.push(grossPair(chunk[j],r.value[j*2],r.value[j*2+1],r.context.slot));}
      catch(e){rejected.push({mint:chunk[j].mint,reason:/^[a-z0-9-]{1,90}$/.test(e.message)?e.message:"census-invalid-pair"});}
  }
  return {rows,rejected};
}
export async function censusPage(rpc,guard,store,{limit=500}={}){
  assert(Number.isInteger(limit)&&limit>=1&&limit<=1000,"census-bounds");
  const checked=await guard.check(),revision=checked.revisions.map(x=>x.payloadSha).join(":");
  const id="gross-census:"+revision+":"+limit;
  let state=store.get(id)??{cursor:null,done:false,pages:0,scanned:0,measured:0,rejected:0,recent:[]};
  if(state.done)return {...state,revision};
  const response=await rpc("getProgramAccountsV2",[String(AMM),{...final,withContext:true,
    minContextSlot:checked.context,limit,dataSlice:{offset:0,length:203},filters:[
      {memcmp:{offset:0,bytes:utils.bytes.bs58.encode(tag)}},
      {memcmp:{offset:9,bytes:utils.bytes.bs58.encode(Buffer.alloc(2))}},
      {memcmp:{offset:75,bytes:String(WSOL)}}],
    ...(state.cursor?{paginationKey:state.cursor}:{})}],3);
  const page=response?.value,slot=response?.context?.slot;
  assert(Number.isSafeInteger(slot)&&slot>=checked.context&&Array.isArray(page?.accounts)&&page.accounts.length<=limit&&
    (page.paginationKey==null||(typeof page.paginationKey==="string"&&page.paginationKey.length>0&&
      page.paginationKey.length<=512&&page.paginationKey!==state.cursor&&!state.recent.includes(page.paginationKey))),"census-invalid-page");
  const candidates=new Map();
  let rejected=0;
  for(const x of page.accounts)try{const h=poolHeader(x.pubkey,x.account);if(candidates.has(h.pool))rejected++;else candidates.set(h.pool,h);}
    catch{rejected++;}
  const measured=await grossPairs(rpc,[...candidates.values()],slot);
  const end=await guard.check();
  assert(end.revisions.map(x=>x.payloadSha).join(":")===revision,"census-revision-changed");
  state={cursor:page.paginationKey??null,done:page.paginationKey==null,pages:state.pages+1,
    scanned:state.scanned+page.accounts.length,measured:state.measured+measured.rows.length,
    rejected:state.rejected+rejected+measured.rejected.length,
    recent:page.paginationKey?[...state.recent,page.paginationKey].slice(-64):[],lastSlot:slot};
  store.commit(revision,id,state,measured.rows,measured.rejected,slot);
  return {...state,revision};
}
