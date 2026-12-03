import anchor from "@coral-xyz/anchor";
import { PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { dardoInstructions } from "../../packages/sdk/instructions.ts";
import { LP_AMOUNT, MARGIN_AMOUNT, ROLE_FLOORS } from "./manifest.mjs";
import { check, classify, deploymentReceipt, finalizeBuffer, reconcilePrior, uploadBudget } from "./preflight.mjs";
import { BUFFER_HEADER, replaceBuffer, rotationState } from "./sbpfv3-buffer.mjs";
import { verifyCandidate } from "./sbpfv3-candidate.mjs";
import { deploymentFeatures } from "./sbpfv3-features.mjs";
import { unsignedFinalization } from "./finalization-message.mjs";
import { awaitBatch } from "./upload-confirm.mjs";
import { LOADER, planChunks, writeChunkSize, writeTransaction } from "./upload-plan.mjs";
import { uploadBuffer } from "./upload.mjs";
import { pause, requireCluster } from "../live/runtime.mjs";

const demoAccounts = ["globalConfig", "market", "marketBook", "sourceConfig", "priceFeed",
  "userMargin", "lpPosition", "tradePosition", "nativeVault", "nativeVault", "nativeVault"];

export async function candidateOperations({ rpc, binary, idl, program, oldBuffer, roleKeys, roles,
  loadReplacement, withProgramKey, deploymentHint, sleep = pause }) {
  verifyCandidate(binary, idl);
  await requireCluster(rpc);
  const connection = rpc.connection;
  const features = await deploymentFeatures(connection);
  const programData = PublicKey.findProgramAddressSync([program.toBuffer()], LOADER)[0];
  const payer = roleKeys.deployer;
  const authority = roleKeys.upgrade;
  const client = dardoInstructions(rpc);
  const roleNames = Object.keys(roleKeys);
  const demoSizes = demoAccounts.map(name => client.program.coder.accounts.size(name));
  const rents = new Map();
  for (const size of new Set([36, binary.length + 45, ...demoSizes])) {
    await sleep(125);
    rents.set(size, await connection.getMinimumBalanceForRentExemption(size, "confirmed"));
  }
  check([...rents.values()].every(rent => Number.isSafeInteger(rent) && rent > 0), "Rent quote unavailable");
  const candidateRent = rents.get(binary.length + 45);
  const programRent = rents.get(36);
  let minSlot = 0;
  let replacement = await loadReplacement(false);

  async function snapshot() {
    const addresses = [program, programData, oldBuffer, ...Object.values(roleKeys)];
    if (replacement) {
      check(!addresses.some(address => address.equals(replacement.key.publicKey)), "Replacement aliases a reserved identity");
      addresses.push(replacement.key.publicKey);
    }
    const { context, value } = await connection.getMultipleAccountsInfoAndContext(addresses,
      { commitment: "confirmed", minContextSlot: minSlot });
    minSlot = context.slot;
    const [programInfo, data, oldInfo, ...accounts] = value;
    const deployment = classify(programInfo, data, binary, programData, authority.toBase58());
    const newInfo = replacement ? accounts.pop() : null;
    check(accounts.every(account => !account || (!account.executable && !account.data.length
      && account.owner.equals(PublicKey.default))), "Operational wallet is not a plain system account");
    const balances = Object.fromEntries(roleNames.map((role, index) => [role, accounts[index]?.lamports ?? 0]));
    const chunkSize = writeChunkSize({ payer, authority, buffer: replacement?.key.publicKey ?? oldBuffer,
      blockhash: PublicKey.default.toBase58() });
    const phase = deployment === "matching" ? "deployed"
      : rotationState({ oldInfo, newInfo, authority, binary, chunkSize, candidateRent });
    if (phase === "deployed") check(!oldInfo && !newInfo, "Unexpected live buffer after deployment");
    return { phase, deployment, oldInfo, newInfo, balances, chunkSize, slot: context.slot };
  }

  async function readiness() {
    await reconcilePrior(connection, sleep);
    minSlot = Math.max(minSlot, await connection.getSlot("finalized"));
    return snapshot();
  }

  function rotationMessage(blockhash, address) {
    return new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: replaceBuffer({
      oldBuffer, newBuffer: address, payer, authority, bytes: binary.length, candidateRent,
    }) }).compileToLegacyMessage();
  }

  async function quote(state, blockhash) {
    const progress = state.newInfo ? planChunks(binary, state.newInfo.data.subarray(BUFFER_HEADER), state.chunkSize) : null;
    const writeCount = state.phase === "deployed" ? 0 : progress?.pending.length ?? Math.ceil(binary.length / state.chunkSize);
    const sample = writeTransaction({ payer, authority, buffer: replacement?.key.publicKey ?? oldBuffer, blockhash },
      0, Buffer.alloc(state.chunkSize));
    const writeFee = (await connection.getFeeForMessage(sample.compileMessage(), "confirmed")).value;
    const rotationFee = state.phase === "ready" ? (await connection.getFeeForMessage(
      rotationMessage(blockhash, replacement?.key.publicKey ?? programData), "confirmed")).value : 0;
    check(Number.isSafeInteger(writeFee) && writeFee > 0 && Number.isSafeInteger(rotationFee)
      && (state.phase !== "ready" || rotationFee > 0), "Fee quote unavailable");
    const { uploadFeeEstimate, feeReserve } = uploadBudget(writeCount, writeFee);
    const topUps = Object.entries(ROLE_FLOORS).reduce((sum, [role, floor]) => sum + Math.max(0, floor - state.balances[role]), 0);
    const demo = demoSizes.reduce((sum, size) => sum + rents.get(size), LP_AMOUNT + MARGIN_AMOUNT + topUps);
    const needed = state.phase === "ready"
      ? Math.max(rotationFee, candidateRent + programRent + demo + feeReserve + rotationFee - state.oldInfo.lamports)
      : demo + feeReserve + (state.phase === "rotated" ? programRent : 0);
    return { writeCount, writeFee, rotationFee, uploadFeeEstimate, feeReserve, demo, needed,
      shortfall: Math.max(0, needed - state.balances.deployer) };
  }

  async function simulate(tx, slot, label) {
    const { value } = await connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed",
      minContextSlot: slot });
    check(value.err === null, `${label} simulation rejected; no transaction sent for this step`);
    return value.unitsConsumed;
  }

  function requireSigners() {
    check(roles?.deployer.key.publicKey.equals(payer) && roles?.upgrade.key.publicKey.equals(authority),
      "Operational signer identity mismatch");
  }

  async function status() {
    const state = await snapshot();
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    return { phase: state.phase, slot: state.slot, programId: program.toBase58(), upgrade: authority.toBase58(), features,
      oldBuffer: oldBuffer.toBase58(), oldLamports: state.oldInfo?.lamports ?? 0,
      replacement: replacement?.key.publicKey.toBase58() ?? null, replacementLamports: state.newInfo?.lamports ?? 0,
      balances: state.balances, candidateRent, programRent, ...await quote(state, blockhash) };
  }

  function verifyRotationReceipt(receipt, signature) {
    if (receipt?.meta?.err !== null || receipt.transaction.signatures[0] !== signature) return null;
    const actual = receipt.transaction.message;
    const expected = rotationMessage(actual.recentBlockhash, replacement.key.publicKey);
    if (!Buffer.from(actual.serialize()).equals(expected.serialize())) return null;
    const keys = expected.accountKeys;
    const [payerIndex, oldIndex, newIndex] = [payer, oldBuffer, replacement.key.publicKey].map(key => keys.findIndex(k => k.equals(key)));
    const { preBalances, postBalances, fee } = receipt.meta;
    check(postBalances[oldIndex] === 0 && preBalances[newIndex] === 0 && preBalances[oldIndex] > 0
      && postBalances[newIndex] === candidateRent
      && postBalances[payerIndex] === preBalances[payerIndex] + preBalances[oldIndex] - candidateRent - fee,
      "Rotation balances do not match the approved atomic refund");
    return { signature, slot: receipt.slot, refunded: preBalances[oldIndex],
      funded: candidateRent, fee, payerAfter: postBalances[payerIndex] };
  }

  async function rotationReceipt(signature) {
    const signatures = signature ? [{ signature, err: null }]
      : await connection.getSignaturesForAddress(oldBuffer, { limit: 12 }, "confirmed");
    for (const row of signatures) {
      if (row.err) continue;
      let receipt;
      try { receipt = await connection.getTransaction(row.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }); }
      catch (error) { if (error.code === -32015) continue; throw error; }
      const verified = verifyRotationReceipt(receipt, row.signature);
      if (verified) return verified;
    }
    throw new Error("Rotation receipt could not be verified; reconcile status");
  }

  async function alreadyRotated(state) {
    if (state.phase === "deployed") return { already: true, phase: state.phase, ...await deploymentReceipt(connection, deploymentHint, program) };
    return { already: true, ...await status(), ...await rotationReceipt() };
  }

  async function rotate() {
    requireSigners();
    let state = await snapshot();
    if (state.phase !== "ready") return alreadyRotated(state);
    state = await readiness();
    if (state.phase !== "ready") return alreadyRotated(state);
    await withProgramKey(async () => {});
    const budget = await quote(state, (await connection.getLatestBlockhash("confirmed")).blockhash);
    check(!budget.shortfall, "Insufficient payer balance for atomic replacement");
    if (!replacement) replacement = await loadReplacement(true);
    state = await snapshot();
    check(state.phase === "ready", "Buffer state changed; recheck status before signing");
    const block = await connection.getLatestBlockhash({ commitment: "confirmed", minContextSlot: state.slot });
    const { rotationFee, shortfall } = await quote(state, block.blockhash);
    check(!shortfall, "Insufficient payer balance for atomic replacement");
    const message = rotationMessage(block.blockhash, replacement.key.publicKey);
    const tx = new VersionedTransaction(message);
    const units = await simulate(tx, state.slot, "Atomic replacement");
    tx.sign([roles.deployer.key, roles.upgrade.key, replacement.key]);
    const signature = anchor.utils.bytes.bs58.encode(tx.signatures[0]);
    console.log(JSON.stringify({ phase: "rotation-submission", signature, replacement: replacement.key.publicKey.toBase58() }));
    check(await connection.sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed",
      minContextSlot: state.slot }) === signature, "Rotation RPC returned an unexpected signature");
    const resolution = await awaitBatch({ count: 1, lastValidBlockHeight: block.lastValidBlockHeight, sleep,
      readStatuses: async () => (await connection.getSignatureStatuses([signature])).value,
      readHeight: () => connection.getBlockHeight("finalized") });
    const receipt = await rotationReceipt(signature);
    check(receipt.fee === rotationFee && receipt.refunded === state.oldInfo.lamports,
      "Rotation receipt differs from the reconciled quote");
    minSlot = Math.max(minSlot, receipt.slot, resolution.minContextSlot ?? 0);
    const after = await snapshot();
    check(after.phase === "rotated" && after.newInfo.lamports === candidateRent
      && after.newInfo.data.subarray(BUFFER_HEADER).every(byte => byte === 0), "Confirmed rotation state mismatch");
    return { phase: "rotated", replacement: replacement.key.publicKey.toBase58(), ...receipt, simulationUnits: units };
  }

  async function resume() {
    requireSigners();
    let state = await snapshot();
    if (state.phase === "deployed") return deploymentReceipt(connection, deploymentHint, program);
    check(state.phase === "rotated", "Authorize atomic replacement before upload");
    state = await readiness();
    if (state.phase === "deployed") return deploymentReceipt(connection, deploymentHint, program);
    check(state.phase === "rotated", "Authorize atomic replacement before upload");
    await rotationReceipt();
    const budget = await quote(state, (await connection.getLatestBlockhash("confirmed")).blockhash);
    check(!budget.shortfall, "Insufficient payer balance for upload and finalization");
    await withProgramKey(async () => {});
    await uploadBuffer({
      connection, binary, initialBytes: state.newInfo.data.subarray(BUFFER_HEADER), chunkSize: state.chunkSize,
      payer: roles.deployer.key, authority: roles.upgrade.key, buffer: replacement.key.publicKey, sleep,
      readBuffer: async resolution => {
        const config = { ...resolution, minContextSlot: Math.max(minSlot, resolution.minContextSlot ?? 0) };
        const { context, value: [oldInfo, newInfo] } = await connection.getMultipleAccountsInfoAndContext(
          [oldBuffer, replacement.key.publicKey], config);
        minSlot = context.slot;
        check(rotationState({ oldInfo, newInfo, authority, binary, chunkSize: state.chunkSize, candidateRent }) === "rotated",
          "Replacement buffer changed");
        return newInfo.data.subarray(BUFFER_HEADER);
      },
    });
    const complete = await snapshot();
    check(complete.phase === "rotated" && complete.newInfo.data.subarray(BUFFER_HEADER).equals(binary),
      "Replacement buffer does not match the candidate");
    const { blockhash } = await connection.getLatestBlockhash({ commitment: "confirmed", minContextSlot: complete.slot });
    check(!(await quote(complete, blockhash)).shortfall, "Insufficient payer balance for finalization");
    const units = await simulate(unsignedFinalization({ payer, program, buffer: replacement.key.publicKey,
      authority, bytes: binary.length, rent: programRent, blockhash }), complete.slot, "Candidate finalization");
    const receipt = await withProgramKey(programKeyPath => finalizeBuffer({ rpc, programKeyPath, programId: program,
      bufferPath: replacement.key.publicKey.toBase58(), payerPath: roles.deployer.path, upgradePath: roles.upgrade.path,
      upgrade: authority.toBase58(), binary }));
    minSlot = Math.max(minSlot, receipt.slot);
    check((await snapshot()).phase === "deployed", "Candidate deployment state did not reconcile");
    return { ...receipt, simulationUnits: units };
  }

  async function smokeContext() {
    requireSigners();
    const state = await snapshot();
    check(state.phase === "deployed", "Verify candidate deployment before smoke");
    await deploymentReceipt(connection, deploymentHint, program);
    const report = await quote(state, (await connection.getLatestBlockhash("confirmed")).blockhash);
    return { rpc, client, roles, deployment: state.deployment, report };
  }

  return { status, rotate, resume, smokeContext };
}
