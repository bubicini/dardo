import "server-only";
import { constants, openSync, fstatSync, readFileSync, closeSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { lstatSync } from "node:fs";
import { createHash } from "node:crypto";
import type { PublicKey } from "@solana/web3.js";
import { privateRpcConfig } from "../terminal/upstream";
import { parseHybridManifest, parseHybridMultivenueManifest } from "../../../../../services/hybrid/manifest.mjs";

import { createMultivenueReadiness } from "../../../../../services/hybrid/multivenue-readiness.mjs";
import { configuredGovernor } from "../../../../../services/market-data/governor.mjs";
import { finitePilotOpeningReady } from "../../../../../services/market-data/v4-finite-credit.mjs";
import { CLAUDIA_PILOT_MINT } from "../../../../../services/hybrid/v4-single-market-scope.mjs";
import { MULTIVENUE_IDL_SHA } from "../../../../../packages/sdk/hybrid-risk-v2.ts";

function localFile(path: string | undefined, limit: number) {
  if (!path || !isAbsolute(path)) throw new Error("Private artifact path required");
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size <= 0 || stat.size > limit || (stat.mode & 0o022) !== 0 ||
        (typeof process.getuid === "function" && stat.uid !== process.getuid())) throw new Error("Private artifact invalid");
    const bytes = readFileSync(fd);
    if (bytes.length !== stat.size) throw new Error("Private artifact changed");
    return bytes;
  } finally { closeSync(fd); }
}
let reason = "not_loaded";
function load() {
  reason = "private_hybrid_disabled";
  if (process.env.DARDO_PRIVATE_HYBRID !== "1") return null;
  reason = "shared_budget_missing";
  if (!process.env.DARDO_HELIUS_BUDGET_DB) return null;
  reason = "private_rpc_configuration";
  const rpc = privateRpcConfig(process.env);
  if (!rpc) return null;
  reason = "private_origin_configuration";
  const origin = process.env.DARDO_HYBRID_ORIGIN;
  if (!origin || !(origin === rpc.codespace || origin === "http://localhost:3000" || origin === "http://127.0.0.1:3000")) return null;
  try {
    reason = "manifest_artifact";
    const manifestBytes = localFile(process.env.DARDO_HYBRID_MANIFEST, 262144);
    const rawManifest=JSON.parse(manifestBytes.toString("utf8"));
    const revision=rawManifest.version===4?4:1;
    const manifest = revision===4?parseHybridMultivenueManifest(rawManifest):parseHybridManifest(rawManifest);
    reason = "idl_artifact";
    const idlBytes = localFile(process.env.DARDO_HYBRID_IDL, 1_048_576);
    reason = "idl_hash";
    if (createHash("sha256").update(idlBytes).digest("hex") !== (revision===4?MULTIVENUE_IDL_SHA:"7fd1fbd75a58d0242017b70136778f0a7d4a49e2ef459997dca639172c9f8348")) return null;
    let execution: { approval: {id:string;expiresAt:number;maxAttempts:number}; journalPath:string; assertArmed:()=>boolean; openingReady?:(mint:string,evidenceHash:string)=>boolean } | undefined;
    if(process.env.DARDO_HYBRID_EXECUTION === "1"){
      reason = "execution_artifacts";
      const path=process.env.DARDO_HYBRID_EXECUTION_APPROVAL,journalPath=process.env.DARDO_HYBRID_OWNER_JOURNAL;
      const approvalBytes=localFile(path,4096),raw=JSON.parse(approvalBytes.toString("utf8"));
      const sha=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
      if(!raw||Object.keys(raw).sort().join(",")!=="expiresAt,id,journalPath,manifestSha,maxAttempts,mode,origin"||
         raw.mode!==(revision===4?"devnet-multivenue-owner-execution":"devnet-owner-execution")||raw.origin!==origin||raw.manifestSha!==sha(manifestBytes)||
         !/^[0-9a-f]{64}$/.test(raw.id)||!Number.isSafeInteger(raw.expiresAt)||raw.expiresAt>Date.now()+3600000||
         !Number.isInteger(raw.maxAttempts)||raw.maxAttempts<1||raw.maxAttempts>64||!journalPath||!isAbsolute(journalPath)||raw.journalPath!==journalPath)throw Error("Invalid execution approval");
      const journal=lstatSync(journalPath);
      if(!journal.isFile()||(journal.mode&0o077)!==0||(typeof process.getuid==="function"&&journal.uid!==process.getuid()))throw Error("Existing private journal required");
      const approval={id:raw.id as string,expiresAt:raw.expiresAt as number,maxAttempts:raw.maxAttempts as number};
      const digest=sha(approvalBytes);
      const readyRoot=process.env.DARDO_HYBRID_MULTIVENUE_HEALTH;
      if(revision===4&&(!readyRoot||!isAbsolute(readyRoot)))throw Error("Private multivenue worker health path required");
      let openingReady:((mint:string,evidenceHash:string)=>boolean)|undefined;
      if(revision===4){
        const oraclePath=join(readyRoot!,"oracle-approval.json"),oracleBytes=localFile(oraclePath,32768),oracleDigest=sha(oracleBytes),oracle=JSON.parse(oracleBytes.toString("utf8"));
        if(oracle.mode!=="devnet-test-sol-only"||oracle.manifestSha!==sha(manifestBytes)||oracle.ownerApprovalId!==approval.id||oracle.expiresAt!==approval.expiresAt)throw Error("Oracle approval identity mismatch");
        const finite=Object.hasOwn(oracle,"pilotMint");
        if(finite&&(oracle.pilotMint!==CLAUDIA_PILOT_MINT||!Number.isSafeInteger(oracle.pilotCreditBaseline)||oracle.pilotCreditBaseline<0))throw Error("Invalid finite pilot approval");
        const healthReady=createMultivenueReadiness({root:readyRoot!,manifestSha:sha(manifestBytes),approvalId:approval.id,deploymentSha:manifest.deployment.elfSha});
        openingReady=(mint,evidenceHash)=>{
          try{return sha(localFile(oraclePath,32768))===oracleDigest&&(!finite||(mint===CLAUDIA_PILOT_MINT&&finitePilotOpeningReady(configuredGovernor()?.status(),oracle.pilotCreditBaseline)))&&healthReady(mint,evidenceHash);}catch{return false;}
        };
      }
      execution={approval,journalPath,openingReady,assertArmed:()=>{
        try{return Date.now()<approval.expiresAt&&sha(localFile(path,4096))===digest;}catch{return false;}
      }};
    }
    reason = "ready";
    return { rpc, origin, manifest, idlBytes, execution, revision };
  } catch { return null; }
}
let config: ReturnType<typeof load> | undefined;
export function hybridConfig() { return config === undefined ? (config = load()) : config; }
export function hybridMarketMints(): string[] {
  return hybridConfig()?.manifest.markets.map((m: { readonly mint: PublicKey }) => m.mint.toBase58()) ?? [];
}

export function hybridExecutionEnabled():boolean { return Boolean(hybridConfig()?.execution); }
export function hybridConfigStatus():string { hybridConfig(); return reason; }
