import { constants } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { clusterApiUrl, Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { APPROVED } from "../../services/deploy/manifest.mjs";
import { check, DATA, ID, reconcilePrior } from "../../services/deploy/preflight.mjs";
import { verifyCandidate } from "../../services/deploy/sbpfv3-candidate.mjs";
import { deploymentFeatures } from "../../services/deploy/sbpfv3-features.mjs";
import { requireCustodyLock } from "../../services/deploy/sbpfv3-custody.mjs";
import { helius, requireCluster } from "../../services/live/runtime.mjs";
import { pilotInstructions } from "../../packages/sdk/pilot.ts";
import { marketAccounts, pilotBudgetAddress } from "../../packages/sdk/instructions.ts";
import idl from "../../packages/idl/pilot/adaptive_perps.json" with { type: "json" };
import { demo, replayDemo } from "./release-smoke.mjs";
import { bufferPlan, digest, fee, message, payer, quoteBinary, resolveArtifact, stageBinary,
  submit, upgradeInstruction } from "./release-loader.mjs";

const genesis = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const resize = new PublicKey("EhisBfVtGvEA8bVCVN5VMaYEaX6iTfoUrmcDi8LY7Kxy");
const HASH = {
  pilot: "e7700c153a34c753c910c3aef62ef597d3f704280fb1f33c0aa9fa71936d530c",
  exit: "dceeae0c340505fa548d8ab11f31d141c749b3b103b04ed952c4ebd535f01108",
  idl: "a7e576d53fe58d0c1bebfe1362618bc082a73c33af0f9ac4c6f84ce3bc3aa90d",
};
const custody = join(homedir(), ".dardo-custody");
const load = path => readFile(new URL("../../" + path, import.meta.url));
const readKey = async name => {
  const handle = await open(join(custody, "dardo-" + name + "-keypair.json"), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const s = await handle.stat();
    check(s.isFile() && s.uid === process.getuid() && (s.mode & 0o777) === 0o600, "Signer must be an owned mode-600 file");
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await handle.readFile("utf8"))));
  } finally { await handle.close(); }
};

let phase = "arguments";
try {
  const mode = process.argv[2];
  const transitions = { upgrade: ["baseline", "pilot"], exit: ["pilot", "exit"], restore: ["exit", "baseline"] };
  const status = mode === "status";
  check(status ? process.argv.length === 3 : [...Object.keys(transitions), "smoke", "drain"].includes(mode) &&
    process.argv.length === 4 && process.argv[3] === "--confirm", "Explicit phase confirmation required");
  if (!status) await requireCustodyLock(custody);

  phase = "artifact validation (run pnpm build:program and pnpm build:pilot)";
  const [baseline, legacyIdl, pilot, exit, pilotIdl] = await Promise.all([
    load("target/deploy/adaptive_perps.so"), load("packages/idl/adaptive_perps.json"),
    load("target/gate4d/adaptive_perps.so"), load("target/gate4d/exit/adaptive_perps.so"),
    load("packages/idl/pilot/adaptive_perps.json"),
  ]);
  verifyCandidate(baseline, legacyIdl);
  check(digest(pilot) === HASH.pilot && digest(exit) === HASH.exit && digest(pilotIdl) === HASH.idl &&
    [pilot, exit].every(elf => elf.readUInt32BE(0) === 0x7f454c46 && elf.readUInt16LE(18) === 0xf7 &&
      elf.readUInt32LE(48) === 3), "Review manifest mismatch");
  const artifacts = { baseline, pilot, exit };

  phase = "Devnet genesis and feature verification";
  const rpc = process.env.HELIUS_API_KEY ? helius("devnet") : { genesis, connection: new Connection(clusterApiUrl("devnet"), {
    commitment: "confirmed", disableRetryOnRateLimit: true,
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) }),
  }) };
  await requireCluster(rpc);
  const c = rpc.connection;
  const features = await deploymentFeatures(c);
  const snapshot = async minContextSlot => {
    const { context, value: [program, data, feature] } = await c.getMultipleAccountsInfoAndContext(
      [ID, DATA, resize], { commitment: "confirmed", minContextSlot });
    check(feature?.owner.equals(new PublicKey("Feature111111111111111111111111111111111111")) &&
      feature.data.length === 9 && feature.data[0] === 1 &&
      feature.data.readBigUInt64LE(1) <= BigInt(context.slot), "Automatic upgrade resizing unavailable");
    return { slot: context.slot, phase: resolveArtifact(program, data, artifacts), lamports: data.lamports };
  };

  phase = "artifact reconciliation and funding quote";
  let state = await snapshot();
  const { program, envelope } = pilotInstructions({ connection: c });
  const rents = {};
  for (const name of new Set([...demo.adminAccounts, "userMargin", "tradePosition"])) {
    const size = program.coder.accounts.size(name);
    rents[name] = await c.getMinimumBalanceForRentExemption(size);
    check(Number.isSafeInteger(rents[name]) && rents[name] > 0, "Rent unavailable");
  }
  const { blockhash } = await c.getLatestBlockhash("confirmed");
  const units = await fee(c, message(blockhash, SystemProgram.transfer({ fromPubkey: payer,
    toPubkey: ID, lamports: 1 })));
  // Include all 72 warmup and 40 directional messages and reserve a complete recovery warmup.
  const floors = { admin: demo.CAPITAL + demo.adminAccounts.reduce((sum, name) => sum + rents[name], 0) + 7 * units,
    trader: demo.DEPOSIT + rents.userMargin + 3 * rents.tradePosition + 10 * units,
    publisher: (72 + 40 + 72) * units, keeper: 2 * units };
  const quotePath = async state => {
    const { blockhash: quoteBlockhash } = await c.getLatestBlockhash({ commitment: "confirmed", minContextSlot: state.slot });
    const path = { baseline: ["pilot", "exit", "baseline"], pilot: ["exit", "baseline"], exit: ["baseline"] }[state.phase];
    const steps = {};
    let resizeRent = 0;
    for (const item of path) {
      const binary = artifacts[item];
      const plan = await bufferPlan(binary);
      steps[item] = await quoteBinary(c, binary, plan, await c.getAccountInfo(plan.buffer), quoteBlockhash);
      const dataRent = await c.getMinimumBalanceForRentExemption(45 + binary.length);
      check(Number.isSafeInteger(dataRent) && dataRent > 0, "ProgramData rent unavailable");
      resizeRent = Math.max(resizeRent, dataRent - state.lamports);
    }
    const needed = Object.values(steps).reduce((sum, s) => sum + s.newBufferRent + s.maximumFees, resizeRent);
    const balance = await c.getBalance(payer);
    return { steps, resizeRent, balance, needed, shortfall: Math.max(0, needed - balance) };
  };
  async function requireFlat(exitState) {
    check(exitState.phase === "exit", "Exit binary required before restore");
    const account = idl.accounts.find(x => x.name === "MarketBook");
    // Offset 137 contains the pilot sentinel after the discriminator, keys, eight u64s and active flag.
    const rows = await c.getProgramAccounts(ID, { commitment: "finalized",
      filters: [{ dataSize: program.coder.accounts.size("marketBook") },
        { memcmp: { offset: 0, bytes: Buffer.from(account.discriminator).toString("base64"), encoding: "base64" } },
        { memcmp: { offset: 137, bytes: "1" } }] });
    const envelopeAccount = await c.getAccountInfo(envelope, "finalized");
    if (envelopeAccount) check(envelopeAccount.owner.equals(ID), "Envelope owner mismatch");
    let allocated = 0n;
    for (const { pubkey, account: row } of rows) {
      const book = program.coder.accounts.decode("marketBook", row.data);
      check(marketAccounts(book.market, "pilot").book.equals(pubkey) && book.maxLeverage === 0 && !book.active &&
        ["reserved", "totalLocked", "longOi", "shortOi", "totalFree", "lpCapital", "totalShares"]
          .every(field => book[field].isZero()), "Pilot book has not been reconciled");
      const budget = await c.getAccountInfo(pilotBudgetAddress(book.market), "finalized");
      check(budget?.owner.equals(ID), "Pilot budget unavailable");
      const decoded = program.coder.accounts.decode("pilotBudget", budget.data);
      check(decoded.market.equals(book.market) && decoded.spent.lte(decoded.cap), "Pilot budget mismatch");
      allocated += BigInt(decoded.cap.toString());
    }
    check(allocated === (envelopeAccount ? BigInt(program.coder.accounts.decode("pilotEnvelope",
      envelopeAccount.data).allocated.toString()) : 0n), "Incomplete pilot account inventory");
    return rows.length;
  }
  if (status) {
    const quote = await quotePath(state);
    console.log(JSON.stringify({ ...state, features, hashes: { ...HASH, baseline: digest(baseline) }, ...quote,
      demoFloors: floors, baseFee: units, adminBalance: await c.getBalance(new PublicKey(APPROVED.admin)),
      replayRoleBalances: "Check the dedicated trader, publisher and keeper wallets in Codespaces" }, null, 2));
  } else {
    phase = "custody check and prior transaction expiry";
    const roles = {};
    for (const [name, expected] of Object.entries(APPROVED)) {
      const key = await readKey(name);
      check(key.publicKey.toBase58() === expected, "Operational role mismatch");
      roles[name] = { key };
    }
    await reconcilePrior(c);
    state = await snapshot(await c.getSlot("finalized"));
    if (transitions[mode]) {
      const [from, to] = transitions[mode];
      if (state.phase === to) {
        console.log(JSON.stringify({ already: true, ...state }));
      } else {
        check(state.phase === from, "Unexpected release transition");
        const quote = await quotePath(state);
        check(!quote.shortfall, "Prefunding insufficient for reviewed remaining phases");
        if (mode === "restore") await requireFlat(state);
        phase = "reviewed buffer upload";
        const binary = artifacts[to];
        const plan = await bufferPlan(binary);
        let slot = state.slot;
        const readBuffer = async resolution => {
          const { context, value } = await c.getAccountInfoAndContext(plan.buffer, {
            commitment: resolution?.commitment ?? "confirmed", minContextSlot: Math.max(slot, resolution?.minContextSlot ?? 0),
          });
          slot = context.slot;
          return value;
        };
        await stageBinary(c, binary, plan, quote.steps[to].bufferRent, roles, readBuffer);
        phase = "post-upload artifact and fresh funding reconciliation";
        state = await snapshot(slot);
        check(state.phase === from && !(await quotePath(state)).shortfall, "Starting artifact or payer changed");
        if (mode === "restore") await requireFlat(state);
        phase = "unsigned upgrade simulation and confirmed receipt";
        const receipt = await submit(c, upgradeInstruction(plan.buffer), [roles.deployer.key, roles.upgrade.key],
          "loader-" + mode, payer, state.slot);
        const confirmed = await c.getTransaction(receipt.signature, {
          commitment: "confirmed", maxSupportedTransactionVersion: 0,
        });
        const expectedMessage = message(receipt.blockhash, upgradeInstruction(plan.buffer));
        check(confirmed?.meta?.err === null && confirmed.slot === receipt.slot &&
          Buffer.from(confirmed.transaction.message.serialize()).equals(expectedMessage.serialize()) &&
          (await snapshot(receipt.slot)).phase === to,
          "Receipt unresolved; run status before retry");
        console.log(JSON.stringify({ ...receipt, phase: to, sha256: digest(binary) }));
      }
    } else {
      phase = "dedicated replay identities and funding";
      check(state.phase === (mode === "smoke" ? "pilot" : "exit"), "Wrong binary for replay phase");
      const keys = new Set(Object.values(roles).map(role => role.key.publicKey.toBase58()));
      for (const name of ["trader", "publisher", "keeper"]) {
        const key = await readKey("pilot-" + name);
        const address = key.publicKey.toBase58();
        check(!keys.has(address), "Replay identities must be distinct from Gate 4C authorities");
        keys.add(address);
        roles[name] = { key };
      }
      for (const [name, floor] of Object.entries(floors)) {
        const needed = mode === "smoke" ? floor : { admin: 2 * units, trader: 4 * units, publisher: 72 * units, keeper: 0 }[name];
        check(await c.getBalance(roles[name].key.publicKey) >= needed, "Replay funding insufficient");
      }
      phase = "synthetic replay (use exit then drain after an interruption)";
      console.log(JSON.stringify(await replayDemo(c, roles, mode === "drain")));
    }
  }
} catch {
  console.error("Gate 4D stopped at " + phase + ". Run status before retrying.");
  process.exitCode = 1;
}
