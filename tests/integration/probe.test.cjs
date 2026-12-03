const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Program } = require("@coral-xyz/anchor");
const { Keypair, PublicKey, SystemProgram, Transaction } = require("@solana/web3.js");
const { TransactionMetadata, FailedTransactionMetadata } = require("litesvm");
const { createSvm } = require("../support/litesvm.cjs");
const idl = require("../../target/idl/adaptive_perps.json");

test("Anchor SBF creates, updates and protects probe state", async () => {
  const svm = createSvm();
  const program = new Program(idl, {});
  svm.addProgramFromFile(program.programId, "target/deploy/adaptive_perps.so");

  const authority = Keypair.generate();
  const otherSigner = Keypair.generate();
  for (const signer of [authority, otherSigner]) {
    assert.ok(svm.airdrop(signer.publicKey, 1_000_000_000n) instanceof TransactionMetadata);
  }

  const [probe] = PublicKey.findProgramAddressSync(
    [Buffer.from("bootstrap-probe"), authority.publicKey.toBuffer()],
    program.programId,
  );
  function send(instruction, signer) {
    const tx = new Transaction({
      feePayer: signer.publicKey,
      recentBlockhash: svm.latestBlockhash(),
    }).add(instruction);
    tx.sign(signer);
    return svm.sendTransaction(tx);
  }

  const initialize = await program.methods.initializeProbe().accountsStrict({
    probe, authority: authority.publicKey, systemProgram: SystemProgram.programId,
  }).instruction();
  assert.ok(send(initialize, authority) instanceof TransactionMetadata);

  const created = svm.getAccount(probe);
  assert.ok(created.owner.equals(program.programId));
  const initialState = program.coder.accounts.decode("probe", Buffer.from(created.data));
  assert.ok(initialState.authority.equals(authority.publicKey));
  assert.equal(initialState.value.toString(), "1");

  const increment = (signer) => program.methods.incrementProbe().accountsStrict({
    probe, authority: signer.publicKey,
  }).instruction();
  assert.ok(send(await increment(authority), authority) instanceof TransactionMetadata);
  const updated = svm.getAccount(probe);
  const state = program.coder.accounts.decode("probe", Buffer.from(updated.data));
  assert.equal(state.value.toString(), "2");

  const rejected = send(await increment(otherSigner), otherSigner);
  assert.ok(rejected instanceof FailedTransactionMetadata);
  assert.match(rejected.meta().logs().join("\n"), /ConstraintHasOne/);
  const afterRejection = svm.getAccount(probe);
  assert.deepEqual(afterRejection.data, updated.data);
  assert.equal(afterRejection.lamports, updated.lamports);
});
