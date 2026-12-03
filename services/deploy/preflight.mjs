import { createHash } from "node:crypto";
import { lstat, readFile, writeFile, mkdtemp, rm, open } from "node:fs/promises";
import { constants, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, basename, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { Keypair, PublicKey, Transaction, TransactionInstruction, ComputeBudgetProgram } from "@solana/web3.js";
import { dardoInstructions } from "../../packages/sdk/instructions.ts";
import { helius, requireCluster, pause } from "../live/runtime.mjs";
import { PROGRAM_ID, BIN_SHA, IDL_SHA, APPROVED, ROLE_FLOORS, LP_AMOUNT, MARGIN_AMOUNT } from "./manifest.mjs";

import { planChunks, encodeWrite, failureCategory, CHUNK_BYTES } from "./upload-plan.mjs";
import { awaitBatch, awaitExpiry, remainingGroup, MAX_WRITE_ATTEMPTS, WRITE_GROUP_SIZE, PRIORITY_MICROLAMPORTS } from "./upload-confirm.mjs";

const absolutePaths = {
  binary: fileURLToPath(new URL("../../target/deploy/adaptive_perps.so", import.meta.url)),
  idl: fileURLToPath(new URL("../../packages/idl/adaptive_perps.json", import.meta.url)),
};
export const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const ID = new PublicKey(PROGRAM_ID);
export const DATA = PublicKey.findProgramAddressSync([ID.toBuffer()], LOADER)[0];
const custody = join(homedir(), ".dardo-custody");
const SOLANA_DEVNET_URL = "https://api.devnet.solana.com";
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
export function check(ok, message) { if (!ok) throw new Error(message); }
function solana(args, timeout = 15_000, config = null) {
  try {
    return execFileSync("solana", [...(config ? ["--config", config] : ["--url", SOLANA_DEVNET_URL]), ...args], {
      stdio: ["ignore", "pipe", "pipe"], timeout, maxBuffer: 2_000_000,
    }).toString();
  } catch (error) {
    if (error.code === "ETIMEDOUT") {
      throw new Error(args[0] === "program"
        ? "Devnet upload timed out. Run gate4c status before retrying"
        : "Public Devnet RPC check timed out. Run gate4c status");
    }
    throw new Error(args[0] === "program"
      ? `Solana CLI deploy stopped: ${failureCategory(error)}. Run gate4c status`
      : "Solana CLI RPC check failed. Run gate4c status");
  }
}
export async function secure(path, directory = false) {
  const label = basename(path);
  // Never follow a symlink, change ownership, or read secret bytes here.
  const entry = await lstat(path);
  check((directory ? entry.isDirectory() : entry.isFile()) && entry.uid === process.getuid(),
    `Custody blocked: ${label} must be a real ${directory ? "directory" : "file"} owned by the current user`);
  if ((entry.mode & 0o077) !== 0) {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | (directory ? constants.O_DIRECTORY : 0));
    try {
      const actual = await handle.stat();
      check(actual.dev === entry.dev && actual.ino === entry.ino && actual.uid === process.getuid()
        && (directory ? actual.isDirectory() : actual.isFile()), `Custody changed while checking: ${label}`);
      await handle.chmod(directory ? 0o700 : 0o600);
      const restricted = await handle.stat();
      check((restricted.mode & 0o077) === 0, `Unable to restrict custody permissions: ${label}`);
      console.log(`Custody permissions restricted: ${label}`);
    } finally { await handle.close(); }
  }
  const final = await lstat(path);
  check(final.dev === entry.dev && final.ino === entry.ino
    && (directory ? final.isDirectory() : final.isFile()) && final.uid === process.getuid()
    && (final.mode & 0o077) === 0, `Custody validation failed: ${label}`);
}
export function artifactsValid(binary, idl) {
  return hash(binary) === BIN_SHA && hash(idl) === IDL_SHA && JSON.parse(idl).address === PROGRAM_ID;
}
export async function loadRoles() {
  await secure(custody, true);
  const roles = {};
  for (const [role, approved] of Object.entries(APPROVED)) {
    const path = join(custody, `dardo-${role}-keypair.json`);
    await secure(path);
    const key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await readFile(path, "utf8"))));
    check(key.publicKey.toBase58() === approved, `Wrong public identity for ${role}`);
    roles[role] = { key, path };
  }
  check(new Set(Object.values(APPROVED)).size === 6, "Operational roles must be distinct");
  return roles;
}
export function classify(program, data, binary) {
  if (!program && !data) return "absent";
  check(program?.owner.equals(LOADER) && data?.owner.equals(LOADER)
    && program.executable && program.data.length === 36 && !data.executable && data.data.length === 45 + binary.length
    && program.data.readUInt32LE(0) === 2 && program.data.subarray(4).equals(DATA.toBuffer())
    && data.data.readUInt32LE(0) === 3 && data.data[12] === 1
    && new PublicKey(data.data.subarray(13, 45)).toBase58() === APPROVED.upgrade
    && data.data.subarray(45).equals(binary), "Existing or partial deployment does not match reviewed artifact and authority");
  return "matching";
}

async function withProgramKey(run) {
  const backup = join(custody, "dardo-program-keypair.json.age");
  const identity = join(custody, "dardo-backup-identity.txt");
  await secure(backup);
  await secure(identity);
  const dir = await mkdtemp(join(tmpdir(), "dardo-deploy-"));
  const path = join(dir, "program.json");
  const interrupted = () => { rmSync(dir, { recursive: true, force: true }); process.exit(130); };
  process.once("SIGTERM", interrupted);
  process.once("SIGINT", interrupted);
  try {
    execFileSync("age", ["-d", "-i", identity, "-o", path, backup], { stdio: "ignore" });
    await secure(path);
    const key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await readFile(path, "utf8"))));
    check(key.publicKey.equals(ID), "Backup does not match the original Program ID");
    return await run(path);
  } finally {
    process.off("SIGTERM", interrupted);
    process.off("SIGINT", interrupted);
    await rm(dir, { recursive: true, force: true });
  }
}

async function managedBuffer(connection, config = "confirmed") {
  const path = join(custody, "dardo-buffer-keypair.json");
  try {
    await secure(path);
    const key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await readFile(path, "utf8"))));
    const info = await connection.getAccountInfo(key.publicKey, config);
    if (info) check(info.owner.equals(LOADER) && info.data.length >= 37
      && info.data.readUInt32LE(0) === 1 && info.data[4] === 1
      && new PublicKey(info.data.subarray(5, 37)).toBase58() === APPROVED.upgrade, "Unknown partial buffer state");
    return { key, path, info };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { path, info: null };
  }
}

export async function inspect(requireBackup) {
  const binary = await readFile(absolutePaths.binary);
  check(artifactsValid(binary, await readFile(absolutePaths.idl)), "Default SBF or IDL checksum mismatch");
  const roles = await loadRoles();
  const rpc = helius("devnet");
  await requireCluster(rpc);
  if (requireBackup) check(solana(["genesis-hash"]).trim() === rpc.genesis, "Public deployment RPC is not Devnet");
  const { connection } = rpc;
  const [program, data] = await connection.getMultipleAccountsInfo([ID, DATA], "confirmed");
  const deployment = classify(program, data, binary);
  const buffer = await managedBuffer(connection);
  if (buffer.info) check(buffer.info.data.length === 37 + binary.length
    && buffer.info.data.subarray(37).every((byte,index) => byte === 0 || byte === binary[index]),
    "Partial buffer differs from the reviewed artifact");
  const present = Object.entries(roles);
  const wallets = await connection.getMultipleAccountsInfo(present.map(([,entry]) => entry.key.publicKey),"confirmed");
  check(wallets.every(account => !account || (!account.executable && account.data.length === 0
    && account.owner.equals(PublicKey.default))), "Operational wallet is not a plain system account");
  const balances = Object.fromEntries(present.map(([role],i) => [role,wallets[i]?.lamports ?? 0]));
  const client = dardoInstructions(rpc);
  const cachedRent = new Map();
  async function rent(size) {
    if (!cachedRent.has(size)) {
      await pause(150);
      cachedRent.set(size,await connection.getMinimumBalanceForRentExemption(size));
    }
    return cachedRent.get(size);
  }
  const names = ["globalConfig", "market", "marketBook", "sourceConfig", "priceFeed",
    "userMargin", "lpPosition", "tradePosition", "nativeVault", "nativeVault", "nativeVault"];
  let accountRent = 0;
  for (const name of names) accountRent += await rent(client.program.coder.accounts.size(name));
  const programRent = await rent(36), dataRent = await rent(binary.length + 45), bufferRent = await rent(binary.length + 37);
  const topUps = Object.entries(ROLE_FLOORS).reduce((sum,[role,min]) => sum + Math.max(0,min-balances[role]),0);
  // Budget bound for CLI uploads, initialization, and the first demo. The
  // upgradeable loader recycles the funded buffer at finalization.
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const example = new Transaction({ feePayer: roles.deployer.key.publicKey, recentBlockhash:blockhash });
  example.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICROLAMPORTS }));
  example.add(new TransactionInstruction({ programId:LOADER, data:encodeWrite(0, Buffer.alloc(CHUNK_BYTES)), keys:[
    { pubkey: DATA, isSigner:false, isWritable:true },
    { pubkey: roles.upgrade.key.publicKey, isSigner:true, isWritable:false },
  ] }));
  const sampleWriteFee = (await connection.getFeeForMessage(example.compileMessage(),"confirmed")).value;
  check(Number.isSafeInteger(sampleWriteFee) && sampleWriteFee>0,"Unable to quote Devnet upload fee");
  const totalChunks = Math.ceil(binary.length/CHUNK_BYTES);
  const uploadFeeEstimate = totalChunks*sampleWriteFee;
  // Conservative fee ceiling: up to 1.4M compute units, with the fixed price,
  // in addition to the observed message fee. Reserve all bounded attempts.
  const worstWriteFee = sampleWriteFee + Math.ceil(1_400_000*PRIORITY_MICROLAMPORTS/1_000_000);
  const feeReserve = Math.max(30_000_000,totalChunks*MAX_WRITE_ATTEMPTS*worstWriteFee+64*sampleWriteFee);
  const deploymentRent = deployment === "absent" ? Math.max(0, programRent + dataRent - (buffer.info?.lamports ?? 0)) : 0;
  const needed = deploymentRent + accountRent + topUps + LP_AMOUNT + MARGIN_AMOUNT + feeReserve;
  if (requireBackup) await withProgramKey(async () => {});
  return { rpc, client, roles, deployment, buffer, binary, report: {
    programId: PROGRAM_ID, binarySha256: BIN_SHA, idlSha256: IDL_SHA, upgrade: APPROVED.upgrade,
    binaryBytes: binary.length, deployment, managedBuffer: buffer.info ? "partial" : "unfunded",
    bufferAddress: buffer.key?.publicKey.toBase58() ?? null,
    bufferLamports: buffer.info?.lamports ?? 0,
    bufferProgress: buffer.info ? (() => { const p = planChunks(binary, buffer.info.data.subarray(37)); return { verifiedChunks: p.verifiedChunks, pendingChunks: p.pending.length, totalChunks: p.totalChunks }; })() : null,
    balances, programRent, dataRent, bufferRent, accountRent, topUps, sampleWriteFee, uploadFeeEstimate, feeReserve, needed,
    shortfall: Math.max(0, needed - balances.deployer),
  } };
}

export async function deploy(state) {
  if (state.deployment === "matching") return { alreadyDeployed: true, ...await deploymentReceipt(state.rpc.connection) };
  check(state.report.shortfall === 0, "Insufficient Devnet payer balance");
  const { buffer, roles } = state;
  if (!buffer.key) {
    const key = Keypair.generate();
    await writeFile(buffer.path, JSON.stringify(Array.from(key.secretKey)), {
      flag: constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, mode: 0o600,
    });
  }
  // Public RPC keeps the Helius secret out of argv, child output and CLI config.
  console.log("Uploading reviewed program to Devnet using the existing managed buffer. Timeout: 15 minutes.");
  return withProgramKey(async key => {
    const result = JSON.parse(solana(["program", "deploy", absolutePaths.binary,
      "--program-id", key, "--buffer", buffer.path, "--keypair", roles.deployer.path,
      "--upgrade-authority", roles.upgrade.path, "--max-len", String(state.binary.length), "--use-rpc", "--output", "json"],900_000));
    const [program, data] = await state.rpc.connection.getMultipleAccountsInfo([ID, DATA], "confirmed");
    check(classify(program, data, state.binary) === "matching", "Deployment not confirmed");
    return { deployed: true, ...await deploymentReceipt(state.rpc.connection, result.signature) };
  });
}

// Recovery deliberately requires an already-funded reviewed buffer. It never allocates
// another buffer, changes authorities, closes accounts, or re-signs unexpired writes.
export async function resume(state) {
  if (state.deployment === "matching") return { alreadyDeployed: true, ...await deploymentReceipt(state.rpc.connection) };
  check(state.report.shortfall === 0, "Insufficient Devnet payer balance");
  check(state.buffer.key && state.buffer.info, "No funded managed buffer to resume");
  await withProgramKey(async () => {});
  await requireCluster(state.rpc);
  // Previous uploader did not record blockhashes. Before submitting new
  // writes, expire a fresh validity window and re-read the funded buffer.
  // This also prevents an interrupted earlier recovery from being re-signed
  // while old submissions can still land. Never run two uploaders.
  if (planChunks(state.binary,state.buffer.info.data.subarray(37)).pending.length) {
    const barrier = await state.rpc.connection.getLatestBlockhash("confirmed");
    console.log("Reconciling earlier submissions before new writes.");
    await awaitExpiry({ readHeight:()=>state.rpc.connection.getBlockHeight("finalized"),
      lastValidBlockHeight:barrier.lastValidBlockHeight, sleep:pause });
    state = await inspect(false);
    if (state.deployment === "matching") return {alreadyDeployed:true, ...await deploymentReceipt(state.rpc.connection)};
    check(state.report.shortfall === 0 && state.buffer.key && state.buffer.info, "Funded buffer or budget changed. Run gate4c status");
  }
  const c = state.rpc.connection;
  const payer = state.roles.deployer.key;
  const authority = state.roles.upgrade.key;
  const bufferKey = state.buffer.key.publicKey;
  const plan = planChunks(state.binary, state.buffer.info.data.subarray(37));
  console.log(JSON.stringify({ upload: "resume", verifiedChunks: plan.verifiedChunks, pendingChunks: plan.pending.length, totalChunks: plan.totalChunks,
    priorityMicroLamports: PRIORITY_MICROLAMPORTS }));
  // RPC default rebroadcasts the same signed transaction until expiry.
  // New signatures are allowed only after finalized height exceeds validity
  // and a fresh account read identifies the still-missing byte ranges.
  for (let start = 0; start < plan.pending.length; start += WRITE_GROUP_SIZE) {
    const group = plan.pending.slice(start,start+WRITE_GROUP_SIZE);
    let missing = group;
    for (let attempt = 1; missing.length && attempt <= MAX_WRITE_ATTEMPTS; attempt++) {
      const block = await c.getLatestBlockhash("confirmed");
      const signatures = [];
      for (const item of missing) {
        const tx = new Transaction({ feePayer: payer.publicKey, recentBlockhash: block.blockhash });
        tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICROLAMPORTS }));
        tx.add(new TransactionInstruction({ programId: LOADER, keys: [
          {pubkey: bufferKey, isSigner: false, isWritable: true},
          {pubkey: authority.publicKey, isSigner: true, isWritable: false},
        ], data: encodeWrite(item.offset, item.bytes) }));
        tx.sign(payer, authority);
        const bytes = tx.serialize();
        check(bytes.length <= 1232, "Write exceeds packet size");
        try {
          signatures.push(await c.sendRawTransaction(bytes, { skipPreflight:false, preflightCommitment:"confirmed" }));
        } catch (error) {
          throw new Error(`Buffer write stopped: ${failureCategory(error)}. Run gate4c status`);
        }
        await pause(1250);
      }
      console.log(JSON.stringify({upload:"submitted",attempt,count:signatures.length,lastValidBlockHeight:block.lastValidBlockHeight}));
      const resolution = await awaitBatch({
        readStatuses:async()=> (await c.getSignatureStatuses(signatures)).value,
        readHeight:()=>c.getBlockHeight("finalized"),
        lastValidBlockHeight:block.lastValidBlockHeight, count:signatures.length, sleep:pause,
        onPending:details=>console.log(JSON.stringify({upload:"awaiting-confirmation",...details})),
      });
      const current = await managedBuffer(c,resolution);
      check(current.key?.publicKey.equals(bufferKey) && current.info, "Managed buffer changed. Run gate4c status");
      const data = current.info.data.subarray(37);
      planChunks(state.binary,data); // reject unexpected bytes anywhere
      missing = remainingGroup(group,data);
      if (resolution.commitment === "confirmed") {
        check(missing.length === 0, "Confirmed writes not visible in buffer. Run gate4c status");
      } else if (missing.length) {
        console.log(JSON.stringify({upload:"expired",attempt,remaining:missing.length}));
      }
    }
    check(missing.length === 0, "Bounded buffer retries exhausted. Run gate4c status");
    console.log(JSON.stringify({upload:"confirmed",verifiedChunks:plan.verifiedChunks+start+group.length,totalChunks:plan.totalChunks}));
  }
  // Re-read the entire account, not merely signatures, before finalizing.
  const verified = await inspect(false);
  if (verified.deployment === "matching") return {alreadyDeployed:true, ...await deploymentReceipt(c)};
  check(verified.report.shortfall === 0 && verified.buffer.key?.publicKey.equals(bufferKey)
    && verified.buffer.info?.data.subarray(37).equals(verified.binary), "Buffer not fully verified. Run gate4c status");
  console.log("Buffer bytes match reviewed binary. Finalizing with authenticated Devnet RPC.");
  return withProgramKey(async key => {
    // Private temporary YAML-compatible JSON config: credentials never appear
    // in argv, output, git, or the user's global Solana configuration.
    const config = join(dirname(key), "rpc.json");
    await writeFile(config, JSON.stringify({
      json_rpc_url: state.rpc.connection.rpcEndpoint,
      websocket_url: state.rpc.socket,
      keypair_path: state.roles.deployer.path,
      commitment: "confirmed", address_labels: {},
    }), { flag: "wx", mode: 0o600 });
    check(solana(["genesis-hash"], 30_000, config).trim() === state.rpc.genesis, "CLI RPC is not Devnet");
    // No ELF argument: CLI finalizes the existing fully verified buffer.
    const result = JSON.parse(solana(["program", "deploy", "--program-id", key,
      "--buffer", verified.buffer.path, "--keypair", verified.roles.deployer.path,
      "--upgrade-authority", verified.roles.upgrade.path, "--max-len", String(verified.binary.length),
      "--use-rpc", "--output", "json"], 180_000, config));
    const [program,data] = await c.getMultipleAccountsInfo([ID, DATA], "confirmed");
    check(classify(program,data,verified.binary) === "matching", "Deployment not confirmed. Run gate4c status");
    return {deployed:true, ...await deploymentReceipt(c,result.signature)};
  });
}

async function deploymentReceipt(connection, hint) {
  const newest = await connection.getSignaturesForAddress(ID, { limit: 12 }, "confirmed");
  const candidates = new Set([hint, ...newest.filter(row => !row.err).map(row => row.signature)]
    .filter(s => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s)));
  for (const signature of candidates) {
    const tx = await connection.getTransaction(signature, { commitment:"confirmed", maxSupportedTransactionVersion:0 });
    if (!tx?.meta || tx.meta.err) continue;
    const msg = tx.transaction.message;
    const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
    if (msg.compiledInstructions.some(ix => keys.get(ix.programIdIndex)?.equals(LOADER)
        && Buffer.from(ix.data).subarray(0,4).equals(Buffer.from([2,0,0,0]))
        && keys.get(ix.accountKeyIndexes[2])?.equals(ID))) {
      return { signature, slot:tx.slot, explorer:`https://explorer.solana.com/tx/${signature}?cluster=devnet` };
    }
  }
  throw new Error("Matching program found but confirmed deployment receipt is unavailable");
}
