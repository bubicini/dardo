import { createHash } from "node:crypto";
import { lstat, readFile, writeFile, mkdtemp, rm, open } from "node:fs/promises";
import { constants, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, basename } from "node:path";
import { execFileSync } from "node:child_process";
import { Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { dardoInstructions } from "../../packages/sdk/instructions.ts";
import { helius, requireCluster, pause } from "../live/runtime.mjs";
import { PROGRAM_ID, BIN_SHA, IDL_SHA, APPROVED, ROLE_FLOORS, LP_AMOUNT, MARGIN_AMOUNT } from "./manifest.mjs";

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
function solana(args, timeout = 15_000) {
  try {
    return execFileSync("solana", ["--url", SOLANA_DEVNET_URL, ...args], {
      stdio: ["ignore", "pipe", "ignore"], timeout, maxBuffer: 256_000,
    }).toString();
  } catch (error) {
    if (error.code === "ETIMEDOUT") {
      throw new Error(args[0] === "program"
        ? "Devnet upload timed out. Run gate4c status before retrying"
        : "Public Devnet RPC check timed out. Run gate4c status");
    }
    throw new Error(args[0] === "program"
      ? "Solana CLI deploy stopped. Run gate4c status before retrying"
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

async function managedBuffer(connection) {
  const path = join(custody, "dardo-buffer-keypair.json");
  try {
    await secure(path);
    const key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await readFile(path, "utf8"))));
    const info = await connection.getAccountInfo(key.publicKey);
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
  example.add(new TransactionInstruction({ programId:LOADER, data:Buffer.alloc(916), keys:[
    { pubkey: DATA, isSigner:false, isWritable:true },
    { pubkey: roles.upgrade.key.publicKey, isSigner:true, isWritable:false },
  ] }));
  const sampleWriteFee = (await connection.getFeeForMessage(example.compileMessage(),"confirmed")).value;
  check(Number.isSafeInteger(sampleWriteFee) && sampleWriteFee>0,"Unable to quote Devnet upload fee");
  const uploadFeeEstimate = Math.ceil(binary.length/900)*sampleWriteFee;
  const feeReserve = Math.max(30_000_000,uploadFeeEstimate*2+64*sampleWriteFee);
  const deploymentRent = deployment === "absent" ? Math.max(0, programRent + dataRent - (buffer.info?.lamports ?? 0)) : 0;
  const needed = deploymentRent + accountRent + topUps + LP_AMOUNT + MARGIN_AMOUNT + feeReserve;
  if (requireBackup) await withProgramKey(async () => {});
  return { rpc, client, roles, deployment, buffer, binary, report: {
    programId: PROGRAM_ID, binarySha256: BIN_SHA, idlSha256: IDL_SHA, upgrade: APPROVED.upgrade,
    binaryBytes: binary.length, deployment, managedBuffer: buffer.info ? "partial" : "unfunded",
    bufferAddress: buffer.key?.publicKey.toBase58() ?? null,
    bufferLamports: buffer.info?.lamports ?? 0,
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
