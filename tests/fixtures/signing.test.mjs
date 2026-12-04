import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ComputeBudgetProgram, Keypair, Message, PublicKey, SystemProgram, Transaction, TransactionInstruction,
  TransactionMessage, VersionedTransaction,
} from "@solana/web3.js";
import { signReviewedTransaction } from "../../apps/web/app/r07/live/wallet-provider.ts";
import { computeLimit, maximumNetworkFee, verifiedDevnetFee, withReviewedBudget } from "../../apps/web/app/r07/live/reviewed-wire.ts";

const lighthouse = new PublicKey("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95");

for (const name of ["Phantom", "Solflare"]) {
  test(`${name} conditionally adds fees to an unbudgeted message and leaves an explicitly budgeted wire intact`, async () => {
    let injected = 0;
    const { owner, original, session } = setup((tx, owner) => {
      if (!tx.instructions.some(ix => ix.programId.equals(ComputeBudgetProgram.programId))) {
        tx.instructions.unshift(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
          ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 2500 }));
        injected++;
      }
      return sign(tx, owner);
    }, name);
    await assert.rejects(signReviewedTransaction(session, original, "solana:devnet"), /compute budget changed/);
    assert.equal(injected, 1);
    withReviewedBudget(original);
    const approved = original.serializeMessage();
    const verified = await signReviewedTransaction(session, original, "solana:devnet");
    assert.deepEqual(verified.message.serialize(), approved);
    assert.deepEqual(verified.wire, Uint8Array.from(sign(original, owner)));
    assert.equal(injected, 1);
  });

  const lamports = [0, 0, 0, 0, 0, 0, 0, 0, 0, 4];
  const single = [5, 0, ...lamports];
  const multi = [6, 5, 2, ...lamports, ...[0, 1, 0, 0, 0, 0, 0, 0, 0, 4]];
  for (const [shape, data] of [["single", single], ["multi", multi]]) {
    test(`${name} verifies an appended ${shape} Lamports assertion over the actual returned message`, async () => {
      let returned;
      const { session, original } = setup((tx, owner) => returned = appendGuard(tx, owner, data), name);
      withReviewedBudget(original);
      const packet = await signReviewedTransaction(session, original, "solana:devnet");
      assert.equal(packet.firstGuard, original.instructions.length);
      assert.deepEqual(packet.wire, Uint8Array.from(returned));
      assert.notDeepEqual(packet.message.serialize(), original.serializeMessage());
    });
  }

  test(`${name} rejects Lighthouse escalating a reviewed readonly account to writable`, async () => {
    const target = Keypair.generate().publicKey;
    const { session, original } = setup((tx, owner) => {
      tx.add(new TransactionInstruction({
        programId: lighthouse, data: Buffer.from(single),
        keys: [{ pubkey: target, isSigner: false, isWritable: true }],
      }));
      return sign(tx, owner);
    }, name);
    original.instructions[0].keys.push({ pubkey: target, isSigner: false, isWritable: false });
    await assert.rejects(signReviewedTransaction(session, withReviewedBudget(original), "solana:devnet"),
      /account keys or privileges changed/);
  });

  for (const [price, expectedFee] of [[0, 5000n], [1, 5001n], [100_000, 23_000n]]) {
    test(`${name} accepts price ${price} and verifies the exact RPC fee`, async () => {
      let returned;
      const { session, original } = setup((tx, owner) => {
        tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price });
        return returned = sign(tx, owner);
      }, name);
      const packet = await signReviewedTransaction(session, withReviewedBudget(original), "solana:devnet");
      assert.deepEqual(packet.wire, Uint8Array.from(returned));
      const rpc = { async getFeeForMessage(message) {
        assert.deepEqual(message.serialize(), packet.message.serialize());
        return { value: Number(expectedFee) };
      } };
      assert.equal(await verifiedDevnetFee(rpc, packet.message), expectedFee);
      assert.equal(maximumNetworkFee, 23_000n);
      await assert.rejects(verifiedDevnetFee({ getFeeForMessage: async () => ({ value: Number(expectedFee) + 1 }) }, packet.message),
        /RPC fee did not match/);
      await assert.rejects(verifiedDevnetFee({ getFeeForMessage: async () => ({ value: null }) }, packet.message),
        /network fee could not be verified/);
    });
  }

  test(`${name} accepts the bounded price change with a verified-format Lighthouse assertion`, async () => {
    const { session, original } = setup((tx, owner) => {
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 });
      return appendGuard(tx, owner, single);
    }, name);
    withReviewedBudget(original);
    const signed = await signReviewedTransaction(session, original, "solana:devnet");
    assert.equal(signed.firstGuard, original.instructions.length);
  });

  test(`${name} rejects the same price replacement on Localnet`, async () => {
    const { session, original } = setup((tx, owner) => {
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 });
      return sign(tx, owner);
    }, name, "solana:localnet");
    await assert.rejects(signReviewedTransaction(session, withReviewedBudget(original), "solana:localnet"), /compute budget changed/);
  });

  const negatives = [
    ["fee payer", (tx, owner, other) => { tx.feePayer = other.publicKey; return sign(tx, other, owner); }, /fee payer changed/],
    ["blockhash", (tx, owner, other) => { tx.recentBlockhash = other.publicKey.toBase58(); return sign(tx, owner); }, /blockhash changed/],
    ["signer", (tx, owner, other) => {
      tx.instructions.at(-1).keys.push({ pubkey: other.publicKey, isSigner: true, isWritable: false });
      return sign(tx, owner, other);
    }, /signer set changed/],
    ["new writable account", (tx, owner, other) => {
      tx.instructions.at(-1).keys.push({ pubkey: other.publicKey, isSigner: false, isWritable: true });
      return sign(tx, owner);
    }, /account keys or privileges changed/],
    ["changed accounts", (tx, owner) => {
      tx.instructions.at(-1).keys.reverse();
      return sign(tx, owner);
    }, /reviewed instruction/],
    ["amount with an authorized budget price", (tx, owner) => {
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 });
      tx.instructions.at(-1).data.writeBigUInt64LE(10000n, 4);
      return sign(tx, owner);
    }, /reviewed instruction/],
    ["compute limit", (tx, owner) => {
      tx.instructions[0] = ComputeBudgetProgram.setComputeUnitLimit({ units: computeLimit + 1 });
      return sign(tx, owner);
    }, /compute budget changed/],
    ["above-cap priority fee", (tx, owner) => {
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_001 });
      return sign(tx, owner);
    }, /compute budget changed/],
    ["duplicate Compute Budget opcode", (tx, owner) => {
      tx.instructions.splice(2, 0, ComputeBudgetProgram.setComputeUnitLimit({ units: computeLimit }));
      return sign(tx, owner);
    }, /compute budget changed/],
    ["unknown Compute Budget opcode", (tx, owner) => {
      tx.instructions.splice(2, 0, new TransactionInstruction({
        programId: ComputeBudgetProgram.programId, keys: [], data: Buffer.of(255),
      }));
      return sign(tx, owner);
    }, /compute budget changed/],
    ["malformed Compute Budget opcode", (tx, owner) => {
      tx.instructions[0].data = Buffer.of(2, 0);
      return sign(tx, owner);
    }, /compute budget changed/],
    ["budget instruction with an account", (tx, owner) => {
      tx.instructions[1].keys.push({ pubkey: owner.publicKey, isSigner: false, isWritable: false });
      return sign(tx, owner);
    }, /compute budget changed/],
    ["removed budget instruction", (tx, owner) => {
      tx.instructions.splice(1, 1);
      return sign(tx, owner);
    }, /compute budget changed/],
    ["budget prefix displaced", (tx, owner) => {
      tx.instructions.push(tx.instructions.splice(1, 1)[0]);
      return sign(tx, owner);
    }, /compute budget changed/],
    ["budget-only reorder", (tx, owner) => {
      [tx.instructions[0], tx.instructions[1]] = [tx.instructions[1], tx.instructions[0]];
      return sign(tx, owner);
    }, /compute budget changed/],
    ["above-cap priority fee with a valid Lighthouse assertion", (tx, owner) => {
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_001 });
      return appendGuard(tx, owner, single);
    }, /compute budget changed/],
    ["business order", (tx, owner) => {
      tx.instructions.reverse();
      return sign(tx, owner);
    }, /compute budget changed|reviewed instruction/],
    ["duplicate business instruction", (tx, owner) => {
      tx.add(tx.instructions.at(-1));
      return sign(tx, owner);
    }, /unexpected extra/],
    ["removed business instruction", (tx, owner) => {
      tx.instructions.pop();
      return sign(tx, owner);
    }, /account keys or privileges changed|reviewed instruction/],
    ["wrong program", (tx, owner, other) => {
      tx.instructions.at(-1).programId = other.publicKey;
      return sign(tx, owner);
    }, /account keys or privileges changed|reviewed instruction/],
    ["Lighthouse unknown", (tx, owner) => appendGuard(tx, owner, [255]), /unsupported Lighthouse assertion variant or encoding/],
    ["Lighthouse stateful", (tx, owner) => appendGuard(tx, owner, [0, 0, 0]), /unsupported Lighthouse assertion variant or encoding/],
    ["Lighthouse malformed", (tx, owner) => appendGuard(tx, owner, [5]), /unsupported Lighthouse assertion variant or encoding/],
    ["Lighthouse MemoryClose", (tx, owner) => appendGuard(tx, owner, [1, 0, 0]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse CPI log mode", (tx, owner) => appendGuard(tx, owner, [5, 3, ...lamports]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse failed-only CPI log mode", (tx, owner) => appendGuard(tx, owner, [5, 6, ...lamports]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse Rust repr used as log ordinal", (tx, owner) => appendGuard(tx, owner, [5, 0x11, ...lamports]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse noncanonical Multi length", (tx, owner) => appendGuard(tx, owner, [6, 0, 0x81, 0, ...lamports]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse unsupported operator", (tx, owner) => appendGuard(tx, owner, [...single.slice(0, -1), 8]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse unsupported assertion", (tx, owner) => appendGuard(tx, owner, [5, 0, 1, ...lamports.slice(1)]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse data suffix", (tx, owner) => appendGuard(tx, owner, [...single, 0]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse duplicate", (tx, owner) => appendGuard(tx, owner, [6, 0, 2, ...lamports, ...lamports]), /duplicate Lighthouse assertion/],
    ["Lighthouse over count", (tx, owner) => appendGuard(tx, owner, [6, 0, 5, ...Array(5).fill(lamports).flat()]), /unsupported Lighthouse assertion variant/],
    ["Lighthouse unexpected new readonly account", (tx, owner, other) => {
      tx.add(new TransactionInstruction({ programId: lighthouse,
        keys: [{ pubkey: other.publicKey, isSigner: false, isWritable: false }], data: Buffer.from(single) }));
      return sign(tx, owner);
    }, /account keys or privileges changed/],
    ["Lighthouse invalid signature on the altered message", (tx, owner) => {
      const exact = sign(tx, owner);
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 });
      const changed = appendGuard(tx, owner, single);
      exact.copy(changed, 1, 1, 65);
      return changed;
    }, /invalid owner signature/],
    ["Lighthouse new writable", (tx, owner, other) => {
      tx.add(new TransactionInstruction({ programId: lighthouse,
        keys: [{ pubkey: other.publicKey, isSigner: false, isWritable: true }], data: Buffer.from([5]) }));
      return sign(tx, owner);
    }, /account keys or privileges changed/],
    ["missing signature", tx => tx.serialize({ requireAllSignatures: false, verifySignatures: false }), /missing signature/],
    ["invalid signature", (tx, owner) => {
      const wire = sign(tx, owner);
      wire[1] ^= 1;
      return wire;
    }, /invalid owner signature/],
    ["noncanonical trailing bytes", (tx, owner) => Buffer.concat([sign(tx, owner), Buffer.from([0])]), /noncanonical legacy/],
    ["undecodable bytes", () => Uint8Array.of(1, 42), /undecodable/],
    ["oversize", () => new Uint8Array(1233), /invalid transaction size/],
    ["version zero", (tx, owner) => {
      const message = new TransactionMessage({
        payerKey: owner.publicKey, recentBlockhash: tx.recentBlockhash, instructions: tx.instructions,
      }).compileToV0Message();
      const packet = new VersionedTransaction(message);
      packet.sign([owner]);
      return packet.serialize();
    }, /unsupported transaction version/],
    ["key-table-only change", (tx, owner) => {
      const original = tx.compileMessage();
      const accountKeys = [...original.accountKeys];
      const a = accountKeys.length - 1;
      const b = a - 1;
      [accountKeys[a], accountKeys[b]] = [accountKeys[b], accountKeys[a]];
      const remap = i => i === a ? b : i === b ? a : i;
      const message = new Message({
        header: original.header, recentBlockhash: original.recentBlockhash, accountKeys,
        instructions: original.instructions.map(ix => ({
          ...ix, programIdIndex: remap(ix.programIdIndex), accounts: ix.accounts.map(remap),
        })),
      });
      const packet = new VersionedTransaction(message);
      packet.sign([owner]);
      return packet.serialize();
    }, /unexplained legacy message change/],
  ];

  for (const [description, mutate, reason] of negatives) {
    test(`${name} rejects ${description}`, async () => {
      const { session, original } = setup(mutate, name);
      await assert.rejects(signReviewedTransaction(session, withReviewedBudget(original), "solana:devnet"), reason);
    });
  }

  test(`${name} diagnostic reports numeric replacements and queries only the exact message fee`, async () => {
    let returnedBytes;
    const { owner, session, original } = setup((tx, signer) => {
      tx.instructions[0] = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 90_000 });
      tx.instructions[1] = ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 });
      returnedBytes = tx.serializeMessage();
      return sign(tx, signer);
    }, name);
    let lookups = 0;
    const rpc = { async getFeeForMessage(message, commitment) {
      assert.equal(commitment, "confirmed");
      assert.deepEqual(message.serialize(), returnedBytes);
      lookups++;
      return { value: 23_000 };
    } };
    await assert.rejects(signReviewedTransaction(session, withReviewedBudget(original), "solana:devnet", undefined, rpc), error => {
      assert.match(error.message, /Nothing submitted/);
      assert.match(error.message, /limit 180000 CU.*price 0 µlamports\/CU/);
      assert.match(error.message, /compute budget changed.*price 90000 µlamports\/CU.*limit 200000 CU/);
      assert.match(error.message, /18000 lamports.*2 replaced, 2 moved.*23000 lamports/);
      assert.equal(error.message.includes(owner.publicKey.toBase58()), false);
      assert.equal(error.message.includes(returnedBytes.toString("base64")), false);
      return true;
    });
    assert.equal(lookups, 1);
  });

  test(`${name} diagnostic reports an unsupported budget opcode without querying fees`, async () => {
    const { session, original } = setup((tx, owner) => {
      tx.instructions.splice(2, 0, new TransactionInstruction({
        programId: ComputeBudgetProgram.programId, keys: [], data: Buffer.of(37, 14, 15, 16),
      }));
      return sign(tx, owner);
    }, name);
    let lookups = 0;
    const rpc = { async getFeeForMessage() { lookups++; } };
    await assert.rejects(signReviewedTransaction(session, withReviewedBudget(original), "solana:devnet", undefined, rpc),
      /unsupported opcode 37.*1 added.*RPC fee for returned message unavailable/);
    assert.equal(lookups, 0);
  });

  test(`${name} rejects a wrong response count and reports a rejected request`, async () => {
    const { session, original } = setup(sign, name);
    const feature = session.wallet.features["solana:signTransaction"];
    feature.signTransaction = async () => [];
    await assert.rejects(signReviewedTransaction(session, original, "solana:devnet"), /unexpected number/);
    feature.signTransaction = async () => { throw Object.assign(new Error("User rejected"), { code: 4001 }); };
    await assert.rejects(signReviewedTransaction(session, original, "solana:devnet"), { code: 4001 });
  });
}

function setup(mutate, name, signingChain = "solana:devnet") {
  const owner = Keypair.generate();
  const other = Keypair.generate();
  const original = new Transaction({ feePayer: owner.publicKey, recentBlockhash: Keypair.generate().publicKey.toBase58() })
    .add(SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 99 }));
  const account = { address: owner.publicKey.toBase58(), publicKey: owner.publicKey.toBytes(), chains: [signingChain] };
  const wallet = { name, features: { "solana:signTransaction": {
    async signTransaction({ chain, transaction, account: requestAccount }) {
      assert.equal(chain, signingChain);
      assert.equal(requestAccount, account);
      const tx = Transaction.from(transaction);
      return [{ signedTransaction: Uint8Array.from(mutate(tx, owner, other)) }];
    },
  } } };
  return { owner, session: { wallet, account, owner: account.address }, original };
}

function sign(tx, ...signers) {
  tx.sign(...signers);
  assert.ok(tx.verifySignatures());
  return tx.serialize();
}

function appendGuard(tx, owner, data) {
  tx.add(new TransactionInstruction({
    programId: lighthouse, keys: [{ pubkey: owner.publicKey, isSigner: false, isWritable: false }], data: Buffer.from(data),
  }));
  return sign(tx, owner);
}
