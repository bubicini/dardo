// Exact wallet-first -> hybrid -> wallet-first rehearsal, BEFORE any hybrid marker or custody initialization. Never use this recovery after migration.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Keypair, PublicKey, Transaction } = require("@solana/web3.js");
const { FailedTransactionMetadata, FeatureSet, TransactionMetadata } = require("litesvm");
const { createTerminalFixture } = require("../support/terminal.cjs");

for (const autoResize of [false]) test(`H5.1 pre-marker recovery ${autoResize ? "probes automatic resize" : "extends, upgrades and rolls back"} with the local SBPFv3 loader`, async t => {
  const { LOADER } = await import("../../services/deploy/upload-plan.mjs");
  const {readFileSync}=require("node:fs"),{createHash}=require("node:crypto");
  const artifact=(path,version)=>{
    const bytes=readFileSync(path);
    assert.equal(createHash("sha256").update(bytes).digest("hex"),version==="previous"?"7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234":"ef34d7b211126a366d60c3dd0df8f62aeb4b6f82c7d658e82f93fd93ad6d1057");
    assert.equal(bytes.readUInt32LE(48),3);
    return bytes;
  };
  const { checkedIdl, extendInstruction, FEATURES, METADATA, MINIMUM_EXTEND_BYTES, program, programData,
    upgradeInstructions, verifyBuffer, verifyDeployment } = await import("../../services/deploy/gate5e-rehearsal.mjs");
  const { dardoInstructions, marginAddress, marketAccounts } = await import("../../packages/sdk/instructions.ts");
  const previousPath = process.env.DARDO_PREVIOUS_ELF;
  const previous = artifact(previousPath, "previous");
  const candidate = artifact(process.env.DARDO_CANDIDATE_ELF, "candidate");
  checkedIdl();
  const features = FeatureSet.allEnabled();
  if (autoResize) {
    features.activate(new PublicKey(FEATURES.autoResize).toBytes(), 0n);
    assert.ok(features.isActive(new PublicKey(FEATURES.autoResize).toBytes()));
  }
  const fixture = await createTerminalFixture(previousPath, features);
  const { local, market, owner, other } = fixture;
  const authority = Keypair.generate(), payer = Keypair.generate(), wrong = Keypair.generate();
  assert.ok(local.airdrop(payer.publicKey, 5_000_000_000n) instanceof TransactionMetadata);
  await fixture.initializeMargin(50_000_000n);
  const rent = size => Number(local.minimumBalanceForRentExemption(BigInt(size)));
  const data = local.getAccount(programData);
  data.data[12] = 1;
  authority.publicKey.toBuffer().copy(data.data, 13);
  data.lamports = rent(data.data.length);
  local.setAccount(programData, data);
  const initialProgram = local.getAccount(program);
  const preserved = [market, ...Object.values(marketAccounts(market, "live")), marginAddress(market, owner.publicKey), owner.publicKey];
  const snapshot = () => preserved.map(address => local.getAccount(address));
  const before = snapshot();
  const balance = () => local.getAccount(payer.publicKey).lamports;
  const read = (elf, capacity) => verifyDeployment(local.getAccount(program), local.getAccount(programData), elf, authority.publicKey, capacity);
  const prior = read(previous);

  function packet(instructions, ...signers) {
    local.expireBlockhash();
    const tx = new Transaction({ feePayer: payer.publicKey, recentBlockhash: local.latestBlockhash() }).add(...instructions);
    tx.sign(payer, ...signers);
    return tx;
  }
  function seedBuffer(elf) {
    const key = Keypair.generate().publicKey;
    const metadata = Buffer.alloc(METADATA.buffer);
    metadata.writeUInt32LE(1);
    metadata[4] = 1;
    authority.publicKey.toBuffer().copy(metadata, 5);
    const bytes = Buffer.concat([metadata, elf]);
    local.setAccount(key, { data: bytes, owner: LOADER, executable: false, lamports: rent(bytes.length) });
    verifyBuffer(local.getAccount(key), elf, authority.publicKey);
    return key;
  }
  const next = seedBuffer(candidate);
  const instructions = upgradeInstructions(next, authority.publicKey, payer.publicKey);
  const tooSmall = local.simulateTransaction(packet(instructions, authority));
  if (autoResize) {
    if (tooSmall instanceof FailedTransactionMetadata) {
      assert.match(tooSmall.meta().logs().join("\n"), /ProgramData account not large enough/);
      t.skip("This LiteSVM build ignores the requested SIMD-0433 activation for the Upgrade instruction.");
      return;
    }
    const canary = await dardoInstructions({ connection: fixture.connection }).initializeMargin(market, other.publicKey);
    for (const [buffer, elf, slot] of [[next, candidate, 4n], [seedBuffer(previous), previous, 8n]]) {
      local.warpToSlot(slot);
      const was = local.getAccount(programData).lamports + local.getAccount(buffer).lamports + balance();
      const receipt = local.sendTransaction(packet(upgradeInstructions(buffer, authority.publicKey, payer.publicKey), authority));
      assert.ok(receipt instanceof TransactionMetadata, receipt.meta?.().logs().join("\n"));
      const deployed = read(elf);
      assert.equal(deployed.slot, Number(slot));
      assert.equal(deployed.lamports, rent(METADATA.programData + elf.length));
      assert.equal(local.getAccount(buffer), null);
      assert.equal(was - balance() - deployed.lamports, 10000);
      assert.deepEqual(local.getAccount(program), initialProgram);
      assert.deepEqual(snapshot(), before);
      local.warpToSlot(slot + 1n);
      const simulation = local.simulateTransaction(packet([canary], other));
      assert.ok(!(simulation instanceof FailedTransactionMetadata));
      t.diagnostic(`Automatic resize ${JSON.stringify(deployed)} fee 10000 CU ${receipt.computeUnitsConsumed()}`);
    }
    return;
  }
  assert.ok(candidate.length > previous.length, "Expected larger candidate");
  assert.ok(tooSmall instanceof FailedTransactionMetadata, "Local bank silently enabled auto-resize");
  assert.match(tooSmall.meta().logs().join("\n"), /ProgramData account not large enough/);
  // Manual local loader only. Do not extend the actual Devnet program.
  const extensionBytes=Math.max(MINIMUM_EXTEND_BYTES,candidate.length-previous.length);
  const baseBalance = balance();
  const extension = local.sendTransaction(packet([extendInstruction(payer.publicKey, extensionBytes)]));
  assert.ok(extension instanceof TransactionMetadata, extension.meta?.().logs().join("\n"));
  const capacity = previous.length + extensionBytes;
  const extended = read(previous, capacity);
  assert.equal(extended.lamports, rent(METADATA.programData + capacity));
  assert.equal(baseBalance - balance(), extended.lamports - prior.lamports + 5000);
  assert.deepEqual(snapshot(), before);
  local.warpToSlot(4n);

  const unauthorized = local.simulateTransaction(packet(upgradeInstructions(next, wrong.publicKey, payer.publicKey), wrong));
  assert.ok(unauthorized instanceof FailedTransactionMetadata);
  assert.match(unauthorized.meta().logs().join("\n"), /IncorrectAuthority|Incorrect authority|Incorrect upgrade authority/);
  assert.deepEqual(read(previous, capacity), extended);

  const sdk = dardoInstructions({ connection: fixture.connection });
  const canary = await sdk.initializeMargin(market, other.publicKey);
  for (const [label, buffer, elf, slot] of [["upgrade", next, candidate, 4n], ["rollback", seedBuffer(previous), previous, 8n]]) {
    local.warpToSlot(slot);
    const bufferRent = local.getAccount(buffer).lamports;
    const payerBefore = balance();
    const receipt = local.sendTransaction(packet(upgradeInstructions(buffer, authority.publicKey, payer.publicKey), authority));
    assert.ok(receipt instanceof TransactionMetadata, receipt.meta?.().logs().join("\n"));
    const deployed = read(elf, capacity);
    assert.equal(deployed.slot, Number(slot));
    assert.equal(deployed.lamports, extended.lamports);
    assert.equal(local.getAccount(buffer), null);
    assert.equal(balance() - payerBefore, bufferRent - 10000);
    assert.deepEqual(local.getAccount(program), initialProgram);
    assert.deepEqual(snapshot(), before);
    local.warpToSlot(slot + 1n);
    const probe = local.simulateTransaction(packet([canary], other));
    assert.ok(!(probe instanceof FailedTransactionMetadata), probe.meta().logs().join("\n"));
    assert.equal(local.getAccount(marginAddress(market, other.publicKey)), null);
    t.diagnostic(`${label} ${JSON.stringify(deployed)}, spill ${bufferRent}, fee 10000, CU ${receipt.computeUnitsConsumed()}`);
  }
  t.diagnostic(`extension rent ${extended.lamports - prior.lamports}, fee 5000, CU ${extension.computeUnitsConsumed()}`);
});
