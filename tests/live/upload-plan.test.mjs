import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair, Transaction } from '@solana/web3.js';
import { planChunks, encodeWrite, failureCategory, writeChunkSize, writeTransaction, signedWrite } from '../../services/deploy/upload-plan.mjs';
test('fully matching buffer schedules no writes', () => {
  const b = Buffer.alloc(730088, 42);
  const p = planChunks(b, Buffer.from(b), 840);
  assert.equal(p.pending.length, 0); assert.equal(p.totalChunks, 870);
});
test('partial buffer schedules only differing chunks including tail', () => {
  const b = Buffer.alloc(730088, 42), current = Buffer.from(b);
  current.fill(0, 900, 1800); current.fill(0, 729900);
  const p = planChunks(b, current, 840);
  assert.deepEqual(p.pending.map(x => [x.offset,x.bytes.length]), [[840,840],[1680,840],[729120,840],[729960,128]]);
  for(const x of p.pending) x.bytes.copy(current,x.offset);
  assert.equal(planChunks(b,current,840).pending.length,0);
});
test('rejects incompatible bytes or length', () => {
  assert.throws(()=>planChunks(Buffer.from([1,2]),Buffer.from([1,3]), 840));
  assert.throws(()=>planChunks(Buffer.from([1,2]),Buffer.from([1]), 840));
});
test('loader write encoding and bounds', () => {
  const data=encodeWrite(900, Buffer.from([3,4,5]));
  assert.equal(data.toString('hex'),'01000000840300000300000000000000030405');
  assert.throws(()=>encodeWrite(-1,Buffer.from([1]), 840));
  assert.throws(()=>encodeWrite(0,Buffer.alloc(901)));
});
test('diagnostic uses only allowlisted categories', () => {
  assert.equal(failureCategory({stderr:'https://devnet.helius-rpc.com/?api-key=secret 429'}),'rate limited');
  assert.equal(failureCategory({message:'secret material here'}),'unclassified error');
  assert.equal(failureCategory({code:'ETIMEDOUT'}),'timeout');
});

test("pinned web3 serializes both signers, priority instruction, maximum range and tail", () => {
  const payer = Keypair.generate();
  const authority = Keypair.generate();
  const context = { payer: payer.publicKey, authority: authority.publicKey, buffer: Keypair.generate().publicKey,
    blockhash: Keypair.generate().publicKey.toBase58() };
  const old = writeTransaction(context, 0, Buffer.alloc(900));
  old.sign(payer, authority);
  assert.throws(() => old.serialize(), /Transaction too large: 1260 > 1232/);
  assert.throws(() => signedWrite(old, payer, authority), /serialization failed/);
  assert.throws(() => signedWrite(old, Keypair.generate(), authority), /signing failed/);
  const size = writeChunkSize(context);
  assert.equal(size, 840);
  for (const [offset, length, wire] of [[0, size, 1200], [729960, 128, 488]]) {
    const payload = Buffer.alloc(length, 15);
    const raw = signedWrite(writeTransaction(context, offset, payload), payer, authority);
    assert.equal(raw.length, wire);
    const decoded = Transaction.from(raw);
    assert.ok(decoded.verifySignatures());
    assert.equal(decoded.instructions.length, 2);
    assert.deepEqual(decoded.instructions[1].data, encodeWrite(offset, payload));
  }
});
