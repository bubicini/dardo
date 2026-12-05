import { U64_MAX, quote, type Side } from "@adaptive-perps/sdk/quote";
import type { TerminalState } from "./state.ts";
import { pilotReserveTarget } from "./pilot-reserve.ts";

const SOL = 1_000_000_000n;
const BPS = 10_000n;
export const MIN_MARGIN = 10_000_000n;
const MAX_NOTIONAL = 1_000_000_000_000_000n;
const min = (a: bigint, b: bigint) => a < b ? a : b;
const max = (a: bigint, b: bigint) => a > b ? a : b;
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

export function formatUnits(value: bigint, decimals: number) {
  const digits = (value < 0n ? -value : value).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return `${value < 0n ? "−" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

export const sol = (value: bigint) => `${formatUnits(value, 9)} SOL`;
export const price = (value: bigint) => formatUnits(value, 18);
// Presentation only. Floor absolute units; never show tiny nonzero losses as zero.
export function compactSol(value: bigint, unit = true) {
  const abs = value < 0n ? -value : value;
  const sign = value < 0n ? "−" : "";
  return sign + (abs > 0n && abs < 1_000_000n ? "<0.001" : formatUnits(abs / 1_000_000n, 3)) + (unit ? " SOL" : "");
}

export function liquidationLevel(side: Side, entry: bigint, margin: bigint, notional: bigint, koBps: bigint, closeFee: bigint) {
  const direction = side === "long" ? 1n : -1n;
  const lossAtKnockout = margin * koBps / BPS - closeFee;
  return entry - direction * ((lossAtKnockout - 1n) * entry / notional + 1n);
}

export function amount(input: string, units: "sol" | "shares") {
  if (!(units === "sol" ? /^\d{1,20}(\.\d{0,9})?$/ : /^\d{1,20}$/).test(input)) return 0n;
  const [whole, fraction = ""] = input.split(".");
  const parsed = units === "sol" ? BigInt(whole) * SOL + BigInt(fraction.padEnd(9, "0")) : BigInt(whole);
  return parsed <= U64_MAX ? parsed : 0n;
}

// Exact adaptive tier projection. Higher tiers remain unavailable unless the
// verified terminal snapshot exposes a higher source cap.
// No price, governance budget or source authorization is inferred from TVL.
const tiers = [
  { cap: 10, depth: 50n * SOL, age: 21600n, vol: 300n, utilization: 4000n },
  { cap: 5, depth: 10n * SOL, age: 3600n, vol: 500n, utilization: 3000n },
];
function adaptiveRange(state: TerminalState, side: Side, leverage: number) {
  const p=state.profitPolicy, {oracle,capital,reserved,longOi,shortOi,cap}=state;
  const tier=[
    {cap:5,age:3600n,vol:500n,utilization:3000n},
    {cap:10,age:21600n,vol:300n,utilization:4000n},
    {cap:25,age:86400n,vol:150n,utilization:5000n},
    {cap:50,age:604800n,vol:75n,utilization:5500n},
    {cap:100,age:2592000n,vol:25n,utilization:6000n},
  ].find(t=>leverage<=t.cap);
  if (!p || !tier || leverage>cap || leverage>p.maxLeverage || oracle.depth<p.minDepth ||
      oracle.age<max(p.minAge,tier.age) || oracle.volatility>min(p.maxVolatility,tier.vol)) return null;
  const l=BigInt(leverage), imbalance=side==="long"?longOi-shortOi:shortOi-longOi;
  const room=max(0n,min(p.maxPositionReserve,min(p.maxTotalReserved-reserved,
    capital*min(p.utilization,tier.utilization)/BPS-reserved)));
  const n=min(p.maxPositionNotional,min(p.maxGrossOi-longOi-shortOi,p.maxSkew-imbalance));
  if(room<=0n || n<l || l*state.terms.closeBps>=state.terms.koBps) return null;
  const available=(state.margin?.free??0n)+(state.walletSol??0n);
  const lower=max(MIN_MARGIN,ceilDiv(max(0n,-p.maxSkew-imbalance),l));
  const upper=min(n/l,available*BPS/(BPS+l*state.terms.openBps));
  return upper>=lower?{lower,upper,room}:null;
}
// Explain the same hard policy predicates without weakening admission.
export function openingBlocker(state: TerminalState, leverage: number): string {
  const {oracle,profitPolicy:p,terms,cap,capital,reserved}=state;
  if (!state.active) return "Market paused";
  if (oracle.status !== "Active") return `Oracle · ${oracle.status}`;
  if (!capital) return "No LP capital";
  if (terms.cap === 0n) {
    if (!p) return "Risk policy unavailable";
    if (oracle.volatility > p.maxVolatility) return "Volatility limit · new entries paused";
    if (oracle.depth < p.minDepth) return "Liquidity below risk minimum";
    if (oracle.age < p.minAge) return "Market age below risk minimum";
    if (leverage > Math.min(cap,p.maxLeverage)) return "Leverage exceeds market limit";
    if (reserved >= p.maxTotalReserved || reserved * BPS >= capital*p.utilization) return "Capacity reserved";
  }
  return "Market risk limit";
}

function explicitReserve(state: TerminalState, side: Side, margin: bigint, leverage: number, requested?: bigint) {
  const range=adaptiveRange(state,side,leverage);
  if (!range || margin<range.lower || margin>range.upper) throw new Error(openingBlocker(state,leverage));
  const n=margin*BigInt(leverage);
  // Longs receive the maximum available authorized absolute reserve, with
  // no hidden margin/notional multiplier. Shorts cannot exceed natural upside.
  const ceiling=side==="short"?min(range.room,n):range.room;
  // Devnet pilot only: do not allocate the entire pool to a small order.
  // Default target is 20% of nominal, with a 10x-margin target for lower
  // leverage longs. All limits and the reviewed explicit amount still bind.
  const target=state.pilot || state.secondaryPilot ? pilotReserveTarget(n,margin) : ceiling;
  const reserve=requested??min(ceiling,target);
  if (reserve<=0n || reserve>ceiling) throw new Error("Profit reserve no longer available");
  return reserve;
}

// A candidate must fit both the tier and the projected directional exposure.
export function marginRange(state: TerminalState, side: Side, leverage: number) {
  const { oracle, capital, reserved, longOi, shortOi, cap, terms, active } = state;
  if (!active || oracle.status !== "Active" || !capital || leverage > cap || leverage < 1) return null;
  if (terms.cap===0n) { const range=adaptiveRange(state,side,leverage); return range && {lower:range.lower,upper:range.upper}; }
  const available = (state.margin?.free ?? 0n) + (state.walletSol ?? 0n);
  const l = BigInt(leverage);
  const oi = longOi + shortOi;
  const imbalance = side === "long" ? longOi - shortOi : shortOi - longOi;
  const directionalCapacity = oracle.depth / 2n;
  const lower = max(MIN_MARGIN, ceilDiv(max(0n, -directionalCapacity - imbalance), l));
  for (const tier of tiers) {
    if (leverage > tier.cap || tier.cap > cap || oracle.depth < tier.depth ||
        oracle.age < tier.age || oracle.volatility > tier.vol) continue;
    const reserveCapacity = (capital * tier.utilization / BPS - reserved) / terms.cap;
    const notional = min(MAX_NOTIONAL, min(oracle.depth / 4n,
      min(min(oracle.depth, capital * 2n) - oi, directionalCapacity - imbalance)));
    if (notional < l || reserveCapacity < 1n) continue;
    const upper = min(reserveCapacity, min(notional / l, available * BPS / (BPS + l * terms.openBps)));
    if (upper >= lower) return { lower, upper };
  }
  return null;
}

export function openQuote(state: TerminalState, side: Side, margin: bigint, leverage: number, reviewedReserve?: bigint) {
  if (!state.owner) throw new Error("Connect a wallet");
  if (!state.active) throw new Error("Market paused");
  if (state.oracle.status !== "Active") throw new Error(`Oracle · ${state.oracle.status}`);
  if (!state.capital) throw new Error("No LP capital");
  if (margin < MIN_MARGIN) throw new Error("Minimum margin 0.01 SOL");
  const mark = state.oracle.mark;
  const leverageValue = BigInt(leverage);
  const profitReserve = state.terms.cap===0n ? explicitReserve(state,side,margin,leverage,reviewedReserve) : undefined;
  if (state.terms.cap!==0n && reviewedReserve!==undefined) throw new Error("Profit policy changed");
  const values = quote({ margin, leverage: leverageValue, side, entry: mark, mark, terms: state.terms, permissionless: false, profitReserve });
  const shortfall = max(0n, margin + values.openFee - (state.margin?.free ?? 0n));
  if (shortfall > (state.walletSol ?? 0n)) throw new Error("Insufficient wallet SOL for the margin and opening fee");
  const range = marginRange(state, side, leverage);
  if (!range || margin < range.lower || margin > range.upper) throw new Error("Market risk limit");
  const direction = side === "long" ? 1n : -1n;
  const liquidation = liquidationLevel(side, mark, margin, values.notional, state.terms.koBps, values.closeFee);
  const capPrice = mark + direction * ceilDiv(values.reserve * mark, values.notional);
  return { ...values, margin, liquidation, capPrice, mark, shortfall, ...(profitReserve!==undefined && {profitReserve}) };
}

export function positionQuote(state: TerminalState, position: TerminalState["trades"][number]) {
  if (state.oracle.status !== "Active" && state.oracle.status !== "Reduce only") {
    throw new Error(`Oracle · ${state.oracle.status}`);
  }
  return quote({ ...position, leverage: BigInt(position.leverage), mark: state.oracle.mark, permissionless: false });
}

export function availableLeverage(state: TerminalState, side: Side, margin: bigint) {
  for (let leverage = state.cap; leverage >= 1; leverage--) {
    const range = marginRange(state, side, leverage);
    if (range && (!margin || (margin >= range.lower && margin <= range.upper))) return leverage;
  }
  return 0;
}

export function poolLocked(state: TerminalState) {
  return state.reserved !== 0n || state.longOi !== 0n || state.shortOi !== 0n;
}
