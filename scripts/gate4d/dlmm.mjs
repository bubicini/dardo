// Research-only wire reader for Meteora DLMM IDL 0.12.0 and PDA helpers at
// github.com/MeteoraAg/dlmm-sdk/tree/1532e540db41ac405dbf4c5bb2ddfceaa1f98ff1
import { PublicKey } from "@solana/web3.js";
import { TOKEN, WSOL } from "../../services/live/pumpswap.mjs";

export const DLMM = new PublicKey("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo");
const PAIR = Buffer.from([33, 11, 49, 98, 181, 101, 177, 13]);
const ARRAY = Buffer.from([92, 142, 92, 220, 5, 148, 70, 181]);
const Q64 = 1n << 64n;
const BINS = 70;
const STRIDE = 144;

function check(ok, reason) { if (!ok) throw new Error(reason); }
const key = (data, at) => new PublicKey(data.subarray(at, at + 32));
const u128 = (data, at) => data.readBigUInt64LE(at) | (data.readBigUInt64LE(at + 8) << 64n);
const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, DLMM)[0];

function account(info, owner, size) {
  check(info && !info.executable && info.owner.equals(owner) && info.data.length === size, "unsupported-account");
  return info.data;
}

export function pairHeader(info, pair, base) {
  const data = account(info, DLMM, 904);
  const [x, y, reserveX, reserveY] = [88, 120, 152, 184].map(offset => key(data, offset));
  const quoteIsX = x.equals(WSOL);
  check(data.subarray(0, 8).equals(PAIR) && (quoteIsX ? y.equals(base) : x.equals(base) && y.equals(WSOL)), "pair-mint-mismatch");
  check(data[82] === 0 && [0, 3].includes(data[75]) && data[35] === 0 && data[36] === 0
    && !data[880] && !data[881] && data[882] === 1, "unsupported-pair-mode");
  check(reserveX.equals(pda(pair.toBuffer(), x.toBuffer())) && reserveY.equals(pda(pair.toBuffer(), y.toBuffer()))
    && !reserveX.equals(reserveY), "pair-reserve-mismatch");
  const active = data.readInt32LE(76);
  const step = data.readUInt16LE(80);
  check(step >= 1 && step <= 400, "unsupported-bin-step");
  const span = Math.ceil(103 / step) + 2;
  const arrays = [];
  for (let i = Math.floor((active - span) / BINS); i <= Math.floor((active + span) / BINS); i++) {
    check(i >= -512 && i < 512, "external-bitmap-unsupported");
    const number = Buffer.alloc(8);
    number.writeBigInt64LE(BigInt(i));
    arrays.push({ index: i, address: pda(Buffer.from("bin_array"), pair.toBuffer(), number),
      marked: Boolean(data[584 + Math.floor((i + 512) / 8)] & (1 << ((i + 512) % 8))) });
  }
  return { x, y, reserveX, reserveY, quoteIsX, active, step, span, arrays, feesX: data.readBigUInt64LE(216),
    feesY: data.readBigUInt64LE(224), baseFeeNumerator: BigInt(data.readUInt16LE(8) * step) * 10n ** BigInt(1 + data[34]) };
}

function vault(info, mint, pair) {
  const data = account(info, TOKEN, 165);
  const native = mint.equals(WSOL);
  check(key(data, 0).equals(mint) && key(data, 32).equals(pair) && data[108] === 1
    && data.readUInt32LE(72) === 0 && data.readUInt32LE(129) === 0
    && data.readUInt32LE(109) === Number(native), "invalid-reserve-vault");
  const amount = data.readBigUInt64LE(64);
  check(!native || Number.isSafeInteger(info.lamports) && BigInt(info.lamports) >= amount + data.readBigUInt64LE(113),
    "unbacked-wsol");
  return amount;
}

export function directionalDepth(bins, active, quoteIsX) {
  const center = bins.find(bin => bin.id === active);
  check(center?.price > 0n, "missing-active-bin-price");
  let up = 0n, down = 0n, sumX = 0n, sumY = 0n;
  for (const { id, x, y, price } of bins) {
    if (x === 0n && y === 0n) continue;
    check(price > 0n && (id < active ? price < center.price : id > active ? price > center.price : price === center.price),
      "inconsistent-bin-price");
    // Exclude a bin exactly at the 1% threshold. For quoteIsX, SOL/token
    // is the reciprocal of the wire Y/X price.
    const lhs = (quoteIsX ? center.price : price) * 10_000n;
    const reference = quoteIsX ? price : center.price;
    if (lhs <= reference * 9_900n || lhs >= reference * 10_100n) continue;
    sumX += x; sumY += y;
    if (quoteIsX) {
      if (id <= active) up += y * Q64 / price;
      if (id >= active) down += x;
    } else {
      if (id >= active) up += x * price / Q64;
      if (id <= active) down += y;
    }
  }
  return { up, down, sumX, sumY, price: center.price, depth: up < down ? up : down };
}

export function decodeDlmm(pair, base, get) {
  const header = pairHeader(get(pair), pair, base);
  const { arrays, quoteIsX, reserveX, reserveY, x, y, active } = header;
  const mint = account(get(base), TOKEN, 82);
  const solMint = account(get(WSOL), TOKEN, 82);
  check(mint[45] === 1 && solMint[45] === 1 && mint[44] <= 9 && solMint[44] === 9
    && mint.readUInt32LE(0) === 0 && mint.readUInt32LE(46) === 0, "unsupported-mint");
  const bins = [];
  for (const { index, address, marked } of arrays) {
    const info = get(address);
    if (!info && !marked) continue;
    const data = account(info, DLMM, 56 + BINS * STRIDE);
    check(data.subarray(0, 8).equals(ARRAY) && data.readBigInt64LE(8) === BigInt(index)
      && key(data, 24).equals(pair) && data[16] <= 2, "invalid-bin-array");
    for (let i = 0; i < BINS; i++) {
      const id = index * BINS + i;
      if (Math.abs(id - active) > header.span) continue;
      const start = 56 + i * STRIDE;
      check(data.readBigUInt64LE(start + 112) === 0n && data.readBigUInt64LE(start + 120) === 0n
        && data.readBigUInt64LE(start + 128) === 0n, "unsupported-open-bin-orders");
      bins.push({ id, x: data.readBigUInt64LE(start), y: data.readBigUInt64LE(start + 8), price: u128(data, start + 16) });
    }
  }
  const curve = directionalDepth(bins, active, quoteIsX);
  const vaultX = vault(get(reserveX), x, pair);
  const vaultY = vault(get(reserveY), y, pair);
  check(curve.sumX <= vaultX - header.feesX && curve.sumY <= vaultY - header.feesY, "unbacked-bin-inventory");
  const scale = 10n ** BigInt(9 + mint[44]);
  const mark = quoteIsX ? Q64 * scale / curve.price : curve.price * scale / Q64;
  check(mark > 0n, "zero-mark");
  return { ...curve, mark, active, step: header.step, quoteIsX, reserveX: reserveX.toBase58(), reserveY: reserveY.toBase58(),
    vaultX, vaultY, baseFeeNumerator: header.baseFeeNumerator, bins, arrays: arrays.map(array => array.address.toBase58()) };
}
