import { AMM, TOKEN, WSOL } from "../../services/live/pumpswap.mjs";

export function syntheticAccounts(expected, reserve = 10_205_000_000_000n) {
  const info = (owner, length, lamports = 1) => ({ owner, data: Buffer.alloc(length), lamports, executable: false });
  const pool = info(AMM, 300);
  Buffer.from([241,154,109,4,17,177,109,188]).copy(pool.data);
  pool.data[8] = expected.bump;
  for (const [offset, key] of [[11, expected.creator], [43, expected.base], [75, WSOL],
    [139, expected.baseVault], [171, expected.quoteVault]]) key.toBuffer().copy(pool.data, offset);
  pool.data.writeBigUInt64LE(1n, 203);
  const mint = info(TOKEN, 82);
  mint.data[44] = 9; mint.data[45] = 1;
  const vault = (key, native) => {
    const a = info(TOKEN, 165, Number(reserve + 2_039_280n));
    key.toBuffer().copy(a.data); expected.pool.toBuffer().copy(a.data, 32);
    a.data.writeBigUInt64LE(reserve, 64); a.data[108] = 1;
    if (native) {
      a.data.writeUInt32LE(1, 109);
      a.data.writeBigUInt64LE(2_039_280n, 113);
    }
    return a;
  };
  const global = info(AMM, 57);
  Buffer.from([149,8,156,202,160,252,176,217]).copy(global.data);
  return [pool, mint, { ...mint, data: Buffer.from(mint.data) }, vault(expected.base, false), vault(WSOL, true), global];
}
