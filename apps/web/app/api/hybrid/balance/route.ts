import { PublicKey, SystemProgram } from "@solana/web3.js";
import { hybridConfig } from "../config";
import { heliusTransport, isPrivateRequest } from "../../terminal/upstream";
import { configuredGovernor } from "../../../../../../services/market-data/governor.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const config=hybridConfig();
const transport=config ? heliusTransport(config.rpc.endpoint) : undefined;
let active=0,started=0,requests=0;
export async function GET(request: Request) {
  const fail=(status:number)=>Response.json({ok:false,code:"HYBRID_BALANCE_UNAVAILABLE"},{status,headers});
  if(!config||!transport||!configuredGovernor()||!isPrivateRequest(request,config.rpc.codespace))return fail(403);
  const url=new URL(request.url),owner=url.searchParams.get("owner");
  if(!owner||!config.manifest.allowedOwners.includes(owner)||url.searchParams.getAll("owner").length!==1||[...url.searchParams.keys()].some(k=>k!=="owner"))return fail(403);
  const now=Date.now();if(now-started>=1000){started=now;requests=0;}
  if(active>=2||++requests>4)return fail(429);
  active++;
  try{
    const key=new PublicKey(owner),connection=transport.connection(AbortSignal.any([request.signal,AbortSignal.timeout(6500)]));
    const {context,value}=await connection.getMultipleAccountsInfoAndContext([key],{commitment:"confirmed"});
    if(!Number.isSafeInteger(context.slot)||context.slot<=0||value.length!==1)return fail(503);
    const account=value[0];
    if(account&&(!account.owner.equals(SystemProgram.programId)||account.executable||account.data.length!==0||!Number.isSafeInteger(account.lamports)||account.lamports<0))return fail(503);
    return Response.json({ok:true,owner,lamports:String(account?.lamports??0),context:context.slot,executionAuthorized:false},{headers});
  }catch{return fail(503);}
  finally{active--;}
}
