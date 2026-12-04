import {
  type Connection, PublicKey, Transaction, type VersionedTransaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { decodeDardoError, dardoInstructions } from "@adaptive-perps/sdk/instructions";
import { U64_MAX, quoteSequenceAllowed, type Side, type Terms } from "@adaptive-perps/sdk/quote";
import { marketIdentity } from "@adaptive-perps/sdk/market";
import { verifyDevnet } from "./devnet.ts";
import { openQuote, poolLocked, positionQuote, price, sol } from "./admission.ts";
import type { TerminalState } from "./state.ts";
import { computeLimit, maximumNetworkFee, ReviewError, verifiedDevnetFee, withReviewedBudget } from "./reviewed-wire.ts";
export { ReviewError } from "./reviewed-wire.ts";

export type Action =
  | { kind: "initializeMargin" | "revoke" }
  | { kind: "depositMargin" | "withdrawMargin" | "depositLp" | "withdrawLp"; amount: bigint }
  | { kind: "open"; side: Side; margin: bigint; leverage: number }
  | { kind: "close"; nonce: bigint };

type ReviewedTrade = { sequence: bigint } & (
  { kind: "open"; nonce: bigint; limitPrice: bigint; maxOpenFee: bigint; terms: Terms; initializeMargin: boolean; profitReserve?: bigint } |
  { kind: "close"; minPayout: bigint; toWallet: boolean }
);

export type Plan = {
  action: Action;
  slot: bigint;
  owner: string;
  mint: string;
  title: string;
  rows: [string, string][];
  instructions: TransactionInstruction[];
  debit: bigint;
  rentSizes: number[];
  trade?: ReviewedTrade;
};

// The economic review and the signed execution window are separate.
// At the observed 200–400ms slots, 128 slots allow ~26–51s of slot
// headroom; the on-chain +3 sequence bound independently remains binding.
const TRADE_REVIEW_SLOTS = 128n;
export const TRADE_CONSENT_MS = 60_000;

export function assertTradeConsent(ageMs: number) {
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > TRADE_CONSENT_MS) {
    throw new ReviewError("The trade review expired. Review the financial limits again.");
  }
}
const REVOKE_REVIEW_SLOTS = 32n;
const CUSTODY_REVIEW_SLOTS = 300n;

function isTrade(action: Action) {
  return action.kind === "open" || action.kind === "close";
}

export function reviewWindow(action: Action) {
  if (isTrade(action)) return TRADE_REVIEW_SLOTS;
  return action.kind === "revoke" ? REVOKE_REVIEW_SLOTS : CUSTODY_REVIEW_SLOTS;
}

export function assertReviewCurrent(action: Action, deadline: bigint, slot: bigint) {
  if (deadline >= slot) return;
  const subject = isTrade(action) ? "The quote" :
    action.kind === "revoke" ? "The revocation review" : "The custody review";
  throw new ReviewError(`${subject} expired. Review it again.`);
}

export async function planAction(connection: Connection, state: TerminalState, action: Action, deadline = state.slot + reviewWindow(action)): Promise<Plan> {
  if (!state.owner) throw new ReviewError("Connect your wallet.");
  assertReviewCurrent(action, deadline, state.slot);
  const owner = new PublicKey(state.owner);
  const sdk = dardoInstructions({ connection });
  const { market } = marketIdentity(new PublicKey(state.mint));
  if (state.market !== market.toBase58()) throw new ReviewError("The market identity could not be verified.");
  const plan: Plan = { action, slot: deadline, owner: state.owner, mint: state.mint, title: "", rows: [], instructions: [], debit: 0n, rentSizes: [] };
  const { kind } = action;
  if (!isTrade(action)) {
    if (kind !== "revoke") plan.rows.push(["Review window", `${CUSTODY_REVIEW_SLOTS} slots · about 2 min`]);
    plan.rows.push(["Review expires at slot", String(deadline)]);
  }

  if (kind === "initializeMargin") {
    if (state.margin) throw new ReviewError("Margin already exists.");
    plan.title = "Initialize margin";
    plan.rentSizes.push(96);
    plan.instructions.push(await sdk.initializeMargin(market, owner));
  } else if (kind === "open" || kind === "close") {
    const { sequence, mark } = state.oracle;
    if (state.oraclePublisher === state.owner) throw new ReviewError("The oracle publisher cannot trade this market.");
    plan.rows.push(["Oracle sequence", sequence.toString()], ["Expires at slot", String(deadline)]);
    if (kind === "open") {
      const values = openQuote(state, action.side, action.margin, action.leverage);
      plan.title = `Open ${action.side.toUpperCase()} · ${action.leverage}×`;
      plan.rows.push(["Margin", sol(action.margin)], ["Position size", sol(values.notional)],
        [action.side === "long" ? "Maximum entry · SOL" : "Minimum entry · SOL", price(mark)],
        ["Maximum open fee", sol(values.openFee)], ["Estimated close fee", sol(values.closeFee)],
        ["Reserved profit cap", sol(values.reserve)]);
      const initializeMargin = !state.margin;
      if (initializeMargin) {
        plan.rentSizes.push(96);
        plan.instructions.push(await sdk.initializeMargin(market, owner));
      }
      if (values.shortfall > 0n) {
        plan.debit = values.shortfall;
        plan.rows.push(["Margin deposit from wallet", sol(values.shortfall)]);
        plan.instructions.push(await sdk.changeMargin(market, owner, "deposit", values.shortfall));
      }
      plan.rentSizes.push(137);
      const intent = { nonce: state.margin?.nonce ?? 0n, sequence, expiresAtSlot: deadline, limitPrice: mark, maxOpenFee: values.openFee };
      plan.trade = { kind: "open", sequence, nonce: intent.nonce, limitPrice: mark, maxOpenFee: values.openFee,
        terms: { ...state.terms }, initializeMargin, ...(values.profitReserve!==undefined && {profitReserve:values.profitReserve}) };
      plan.instructions.push(values.profitReserve!==undefined ?
        await sdk.openReserved(market,owner,action.side,action.margin,action.leverage,intent,values.profitReserve,"live") :
        await sdk.open(market, owner, action.side, action.margin, action.leverage, intent, "live"));
    } else {
      const position = state.trades.find(item => item.nonce === action.nonce);
      if (!position) throw new ReviewError("This position is no longer open.");
      const values = positionQuote(state, position);
      plan.title = `Close ${position.side.toUpperCase()} · ${position.leverage}×`;
      plan.rows.push(["Position size", sol(position.notional)], ["Margin", sol(position.margin)], ["Minimum payout", sol(values.payout)],
        ["Position", `#${position.nonce}`], ["Quoted mark · SOL", price(mark)], ["Estimated close fee", sol(values.closeFee)]);
      const intent = { sequence, expiresAtSlot: deadline, minPayout: values.payout };
      const toWallet = state.walletClose === true;
      plan.rows.push(["Payout destination", toWallet ? "Connected wallet" : "Dardo trading balance"]);
      plan.trade = { kind: "close", sequence, minPayout: intent.minPayout, toWallet };
      plan.instructions.push(await (toWallet ? sdk.closeToWallet : sdk.close)(market, owner, position.nonce, intent, "live"));
    }
  } else if (kind === "revoke") {
    if (!state.session?.active) throw new ReviewError("There is no active session to revoke.");
    plan.title = "Revoke session";
    plan.rows.push(["Delegate", state.session.delegate], ["Generation", String(state.session.generation)]);
    plan.instructions.push(await sdk.revokeSession(market, owner, state.session.generation));
  } else if ("amount" in action) {
    const amount = action.amount;
    if (amount <= 0n || amount > U64_MAX) throw new ReviewError("Enter a valid amount.");
    if (kind === "depositMargin" || kind === "withdrawMargin") {
      if (!state.margin) throw new ReviewError("Initialize margin first.");
      if (kind === "withdrawMargin" && amount > state.margin.free) throw new ReviewError("Insufficient free margin.");
      plan.title = kind === "depositMargin" ? "Deposit margin" : "Withdraw margin";
      plan.debit = kind === "depositMargin" ? amount : 0n;
      plan.rows.push(["Amount", sol(amount)]);
      plan.instructions.push(await sdk.changeMargin(market, owner, kind === "depositMargin" ? "deposit" : "withdraw", amount));
    } else {
      if (poolLocked(state)) throw new ReviewError("LP deposits and withdrawals are locked while positions are open.");
      let minimum: bigint;
      if (kind === "depositLp") {
        if ((!state.capital) !== (!state.shares)) throw new ReviewError("The pool share price is unavailable.");
        minimum = state.shares ? amount * state.shares / state.capital : amount;
        if (state.capital + amount > U64_MAX || state.shares + minimum > U64_MAX) throw new ReviewError("LP capacity exceeded.");
        if (state.lpShares === null) {
          plan.rentSizes.push(80);
          plan.instructions.push(await sdk.initializeLp(market, owner));
        }
        plan.title = "Deposit liquidity";
        plan.debit = amount;
        plan.rows.push(["Amount", sol(amount)], ["Minimum shares", String(minimum)]);
      } else {
        if (state.lpShares === null || amount > state.lpShares || amount > state.shares) throw new ReviewError("Insufficient LP shares.");
        minimum = amount * state.capital / state.shares;
        plan.title = "Withdraw liquidity";
        plan.rows.push(["Shares", String(amount)], ["Minimum assets", sol(minimum)]);
      }
      if (!minimum) throw new ReviewError("The operation rounds down to zero.");
      plan.instructions.push(await sdk.changeLp(market, owner, kind === "depositLp" ? "deposit" : "withdraw", amount, minimum));
    }
  }
  return plan;
}

export async function recheckPlan(connection: Connection, plan: Plan, state: TerminalState) {
  if (state.mint !== plan.mint) throw new ReviewError("The selected market changed. Review again.");
  const { action, trade } = plan;
  if (trade) {
    assertReviewCurrent(action, plan.slot, state.slot);
    const changed = () => new ReviewError("Account or quote changed. Review the transaction again.");
    if (state.owner !== plan.owner || state.oraclePublisher === plan.owner) throw changed();
    if (!quoteSequenceAllowed(trade.sequence, state.oracle.sequence)) {
      throw new ReviewError("The price sequence does not match the reviewed window. Review the trade again.");
    }
    if (trade.kind === "open" && action.kind === "open") {
      const { terms } = trade;
      if ((!state.margin) !== trade.initializeMargin || (state.margin?.nonce ?? 0n) !== trade.nonce ||
          (Object.keys(terms) as (keyof Terms)[]).some(key => state.terms[key] !== terms[key])) throw changed();
      const mark = state.oracle.mark;
      if (action.side === "long" ? mark > trade.limitPrice : mark < trade.limitPrice) {
        throw new ReviewError("The entry price is outside the reviewed limit.");
      }
      const current = openQuote(state, action.side, action.margin, action.leverage,trade.profitReserve);
      if (current.profitReserve!==trade.profitReserve) throw changed();
      if (current.shortfall !== plan.debit) throw new ReviewError("The wallet funding amount changed. Review the trade again.");
      if (current.openFee > trade.maxOpenFee) throw new ReviewError("The opening fee exceeds the reviewed maximum.");
    } else if (trade.kind === "close" && action.kind === "close") {
      const position = state.trades.find(item => item.nonce === action.nonce);
      if (!position || trade.toWallet !== (state.walletClose === true)) throw changed();
      if (positionQuote(state, position).payout < trade.minPayout) {
        throw new ReviewError("The payout is below the reviewed minimum.");
      }
    } else {
      throw changed();
    }
    // Check admissibility with current state, but keep the reviewed intent and its instruction bytes.
    return plan;
  }
  const fresh = await planAction(connection, state, plan.action, plan.slot);
  function contents(plan: Plan) {
    return JSON.stringify([plan.title, plan.rows, plan.instructions.map(ix => ({
      data: ix.data.toString("hex"), keys: ix.keys, programId: ix.programId,
    }))]);
  }
  if (fresh.owner !== plan.owner || contents(fresh) !== contents(plan)) {
    throw new ReviewError("Account or quote changed. Review the transaction again.");
  }
  return fresh;
}

// Only before requesting a wallet signature: refresh the clock and sequence
// within the explicitly authorized economic review. Never regenerate price,
// fee, payout, funding, nonce, terms, owner or instruction accounts.
export async function refreshTradePlan(connection: Connection, reviewed: Plan, state: TerminalState): Promise<Plan> {
  const { trade, action } = reviewed;
  if (state.mint !== reviewed.mint) throw new ReviewError("The selected market changed. Review again.");
  if (!trade) return reviewed;
  if (state.oracle.sequence < trade.sequence) throw new ReviewError("The oracle sequence moved backwards. Review again.");
  const sequence = state.oracle.sequence;
  const deadline = state.slot + reviewWindow(action);
  const refreshed: Plan = { ...reviewed, slot: deadline, trade: { ...trade, sequence } };
  await recheckPlan(connection, refreshed, state);
  const sdk = dardoInstructions({ connection });
  const { market } = marketIdentity(new PublicKey(state.mint));
  const owner = new PublicKey(reviewed.owner);
  const ix = trade.kind === "open" && action.kind === "open"
    ? await (trade.profitReserve!==undefined ?
      sdk.openReserved(market,owner,action.side,action.margin,action.leverage,{
        nonce:trade.nonce,sequence,expiresAtSlot:deadline,limitPrice:trade.limitPrice,maxOpenFee:trade.maxOpenFee,
      },trade.profitReserve,"live") :
      sdk.open(market, owner, action.side, action.margin, action.leverage, {
        nonce: trade.nonce, sequence, expiresAtSlot: deadline, limitPrice: trade.limitPrice, maxOpenFee: trade.maxOpenFee,
      }, "live"))
    : trade.kind === "close" && action.kind === "close"
      ? await (trade.toWallet ? sdk.closeToWallet : sdk.close)(market, owner, action.nonce, {
          sequence, expiresAtSlot: deadline, minPayout: trade.minPayout,
        }, "live")
      : null;
  const last = reviewed.instructions.at(-1);
  if (!ix || !last || !ix.programId.equals(last.programId) || ix.keys.length !== last.keys.length ||
      ix.keys.some((key, i) => !key.pubkey.equals(last.keys[i].pubkey) ||
        key.isSigner !== last.keys[i].isSigner || key.isWritable !== last.keys[i].isWritable)) {
    throw new ReviewError("The trade accounts changed. Review again.");
  }
  return { ...refreshed, instructions: [...reviewed.instructions.slice(0, -1), ix] };
}

export function assertWalletFunds(balance: bigint | null, debit: bigint, rent: bigint, fee: bigint) {
  if ((balance ?? 0n) < debit + rent + fee) {
    throw new ReviewError("Insufficient wallet SOL for the amount, fee or rent.");
  }
}

export async function accountRents(connection: Connection, sizes: number[]) {
  const rents = await Promise.all(sizes.map(size => connection.getMinimumBalanceForRentExemption(size, "confirmed")));
  if (rents.some(rent => !Number.isSafeInteger(rent) || rent <= 0)) {
    throw new ReviewError("The account rent could not be verified.");
  }
  return rents.map(BigInt);
}

export async function prepareTransaction(connection: Connection, plan: Plan, state: TerminalState) {
  const fresh = await recheckPlan(connection, plan, state);
  const [block, rents] = await Promise.all([
    connection.getLatestBlockhash({ commitment: "confirmed", minContextSlot: state.context }),
    accountRents(connection, fresh.rentSizes),
    verifyDevnet(connection),
  ]);
  const transaction = withReviewedBudget(new Transaction({ ...block, feePayer: new PublicKey(plan.owner) }).add(...fresh.instructions));
  const fee = await verifiedDevnetFee(connection, transaction.compileMessage());
  const rent = rents.reduce((total, value) => total + value, 0n);
  assertWalletFunds(state.walletSol, fresh.debit, rent, maximumNetworkFee);
  return { transaction, lastValidBlockHeight: block.lastValidBlockHeight, fee, rent, rents,
    maxFee: maximumNetworkFee, maxDebit: fresh.debit + rent + maximumNetworkFee };
}

export async function simulate(connection: Connection, wire: VersionedTransaction, signed: boolean, firstGuard?: number) {
  const { value } = await connection.simulateTransaction(wire, {
    commitment: "confirmed", sigVerify: signed, replaceRecentBlockhash: false,
  });
  if (value.err === "BlockhashNotFound") throw new ReviewError("The Devnet blockhash expired or is unavailable. Review again.");
  if (value.err) {
    if (firstGuard !== undefined && typeof value.err === "object" && "InstructionError" in value.err) {
      const instruction = value.err.InstructionError;
      if (Array.isArray(instruction) && typeof instruction[0] === "number" && instruction[0] >= firstGuard) {
        throw new ReviewError("A Lighthouse balance assertion failed in signed simulation. Review the transaction again.");
      }
    }
    const error = decodeDardoError(value.logs ?? []);
    if (error?.name === "WrongSequence") throw new ReviewError("The price sequence does not match. Review the trade again.");
    if (error?.name === "QuoteLimit") throw new ReviewError("The price, fee or payout is outside the reviewed limits.");
    if (error?.name === "QuoteExpired") throw new ReviewError("The quote expired. Review it again.");
    throw new ReviewError("Devnet simulation rejected this transaction. Check the current balances and limits, then review again.");
  }
  if (value.unitsConsumed !== undefined && (value.unitsConsumed < 0 || value.unitsConsumed > computeLimit)) {
    throw new ReviewError("The transaction exceeded the reviewed compute limit.");
  }
}
