import test from 'node:test';
import assert from 'node:assert/strict';
import { planChunks, encodeWrite, failureCategory } from '../../services/deploy/upload-plan.mjs';
test('fully matching buffer schedules no writes', () => {
  const b = Buffer.alloc(730088, 42);
  const p = planChunks(b, Buffer.from(b));
  assert.equal(p.pending.length, 0); assert.equal(p.totalChunks, 812);
});
test('partial buffer schedules only differing chunks including tail', () => {
  const b = Buffer.alloc(730088, 42), current = Buffer.from(b);
  current.fill(0, 900, 1800); current.fill(0, 729900);
  const p = planChunks(b, current);
  assert.deepEqual(p.pending.map(x => [x.offset,x.bytes.length]), [[900,900],[729900,188]]);
  for(const x of p.pending) x.bytes.copy(current,x.offset);
  assert.equal(planChunks(b,current).pending.length,0);
});
test('rejects incompatible bytes or length', () => {
  assert.throws(()=>planChunks(Buffer.from([1,2]),Buffer.from([1,3])));
  assert.throws(()=>planChunks(Buffer.from([1,2]),Buffer.from([1])));
});
test('loader write encoding and bounds', () => {
  const data=encodeWrite(900, Buffer.from([3,4,5]));
  assert.equal(data.toString('hex'),'01000000840300000300000000000000030405');
  assert.throws(()=>encodeWrite(-1,Buffer.from([1])));
  assert.throws(()=>encodeWrite(0,Buffer.alloc(901)));
});
test('diagnostic uses only allowlisted categories', () => {
  assert.equal(failureCategory({stderr:'https://devnet.helius-rpc.com/?api-key=secret 429'}),'rate limited');
  assert.equal(failureCategory({message:'secret material here'}),'unclassified error');
  assert.equal(failureCategory({code:'ETIMEDOUT'}),'timeout');
});
