// Read-only diagnosis of the loader-v3 final deployment message.
// Mirrors Agave v2.3.13 deploy_with_max_program_len: SystemProgram::create_account
// followed by DeployWithMaxDataLen. The simulation uses no private keys,
// no valid signatures, and has no sendTransaction path.
import { ComputeBudgetProgram, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY,
  SYSVAR_CLOCK_PUBKEY, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { inspect, ID, DATA, LOADER, check } from "./preflight.mjs";
import { APPROVED, RECOVERY_BUFFER } from "./manifest.mjs";
import { failureCategory } from "./upload-plan.mjs";
import { helius, requireCluster } from "../live/runtime.mjs";

function safeText(value) {
  return String(value).replace(/https?:\/\/\S+|wss?:\/\/\S+/gi, "[redacted-url]")
    .replace(/[\x00-\x1f\x7f]/g, " ").slice(0, 500);
}
async function main() {
  const state = await inspect(false);
  console.log(JSON.stringify({ status: "read-only", ...state.report }, null, 2));
  if (state.deployment === "matching") {
    console.log(JSON.stringify({ diagnostic: "already-deployed", next: "recover receipt" }));
    return;
  }
  check(state.buffer.key?.publicKey.toBase58() === RECOVERY_BUFFER && state.buffer.info,
    "Original funded buffer required");
  check(state.buffer.info.data.subarray(37).equals(state.binary), "Buffer is not fully verified");
  const rpc = helius("devnet");
  await requireCluster(rpc);
  const c = rpc.connection;
  const payer = new PublicKey(APPROVED.deployer);
  const authority = new PublicKey(APPROVED.upgrade);
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2, 0);
  data.writeBigUInt64LE(BigInt(state.binary.length), 4);
  const keys = [
    {pubkey:payer,isSigner:true,isWritable:true},
    {pubkey:DATA,isSigner:false,isWritable:true},
    {pubkey:ID,isSigner:false,isWritable:true},
    {pubkey:new PublicKey(RECOVERY_BUFFER),isSigner:false,isWritable:true},
    {pubkey:SYSVAR_RENT_PUBKEY,isSigner:false,isWritable:false},
    {pubkey:SYSVAR_CLOCK_PUBKEY,isSigner:false,isWritable:false},
    {pubkey:SystemProgram.programId,isSigner:false,isWritable:false},
    {pubkey:authority,isSigner:true,isWritable:false},
  ];
  const {blockhash} = await c.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({payerKey:payer,recentBlockhash:blockhash,instructions:[
    ComputeBudgetProgram.setComputeUnitLimit({units:1_400_000}),
    SystemProgram.createAccount({fromPubkey:payer,newAccountPubkey:ID,lamports:state.report.programRent,space:36,programId:LOADER}),
    new TransactionInstruction({programId:LOADER,keys,data}),
  ]}).compileToLegacyMessage();
  const tx = new VersionedTransaction(message);
  check(tx.signatures.every(sig=>sig.every(byte=>byte===0)), "Diagnostic must remain unsigned");
  const result = await c.simulateTransaction(tx,{sigVerify:false,replaceRecentBlockhash:true,commitment:"confirmed"});
  // Runtime logs and structured errors are from an unsigned loader simulation;
  // never print transport exceptions, URLs, config, key material or transaction bytes.
  console.log(JSON.stringify({
    diagnostic:"unsigned-loader-simulation",
    ok:result.value.err===null,
    error:result.value.err===null?null:safeText(JSON.stringify(result.value.err)),
    unitsConsumed:result.value.unitsConsumed??null,
    logs:(result.value.logs??[]).slice(0,40).map(safeText),
  },null,2));
}
main().catch(error=>{
  console.error(JSON.stringify({diagnostic:"stopped",category:failureCategory(error)}));
  process.exitCode=1;
});
