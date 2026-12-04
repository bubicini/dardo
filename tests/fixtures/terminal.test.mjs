import assert from "node:assert/strict";
import { test } from "node:test";
import { amount, availableLeverage, marginRange, openQuote } from "../../apps/web/app/r07/live/admission.ts";
import { statusOf } from "../../apps/web/app/r07/live/wallet.ts";
import { assertReviewCurrent, assertTradeConsent, reviewWindow } from "../../apps/web/app/r07/live/transaction.ts";
import { U64_MAX, quoteSequenceAllowed } from "../../packages/sdk/quote.ts";

const sol = 1_000_000_000n;

test("the SDK agrees with the program at the signed sequence boundaries", () => {
  for (const sequence of [1n, U64_MAX - 3n]) {
    for (let advance = 0n; advance <= 3n; advance++) {
      assert.equal(quoteSequenceAllowed(sequence, sequence + advance), true);
    }
    assert.equal(quoteSequenceAllowed(sequence, sequence - 1n), false);
  }
  assert.equal(quoteSequenceAllowed(1n, 5n), false);
  assert.equal(quoteSequenceAllowed(-1n, 0n), false);
  assert.equal(quoteSequenceAllowed(U64_MAX, U64_MAX + 1n), false);
});

test("custody, trade and revocation preserve their own inclusive review deadlines", () => {
  for (const kind of ["initializeMargin", "depositMargin", "withdrawMargin", "depositLp", "withdrawLp", "open", "close", "revoke"]) {
    const action = { kind };
    const window = reviewWindow(action);
    assert.equal(window, ["open", "close"].includes(kind) ? 128n : kind === "revoke" ? 32n : 300n);
    assert.doesNotThrow(() => assertReviewCurrent(action, window, window));
    assert.throws(() => assertReviewCurrent(action, window, window + 1n), /expired/);
  }
});
const state = {
  owner: "owner",
  margin: { free: 40n * sol },
  oracle: { status: "Active", age: 21600n, depth: 50n * sol, volatility: 300n, mark: 10n ** 12n },
  active: true, cap: 10, capital: 80n * sol, reserved: 0n, longOi: 0n, shortOi: 0n,
  terms: { cap: 4n, openBps: 6n, closeBps: 6n, koBps: 8500n, rewardCap: 0n },
};

test("the live maximum is an exact admissible size at each configured tier", () => {
  assert.equal(amount("0.000000001", "sol"), 1n);
  assert.equal(amount("0.0000000001", "sol"), 0n);
  for (const side of ["long", "short"]) {
    const atTen = marginRange(state, side, 10);
    assert.equal(atTen.upper, 1_250_000_000n);
    assert.equal(openQuote(state, side, atTen.upper, 10).openFee, 7_500_000n);
    assert.throws(() => openQuote(state, side, atTen.upper + 1n, 10), /Market risk limit/);
    const atOne = marginRange(state, side, 1);
    assert.equal(atOne.upper, 8n * sol);
    assert.equal(openQuote(state, side, atOne.upper, 1).reserve, 32n * sol);
    assert.throws(() => openQuote(state, side, atOne.upper + 1n, 1), /Market risk limit/);
    assert.equal(availableLeverage({ ...state, oracle: { ...state.oracle, depth: 50n * sol - 1n } }, side, 10_000n), 5);
  }
  assert.equal(marginRange({ ...state, oracle: { ...state.oracle, status: "Stale" } }, "long", 1), null);
  const skewed = { ...state, longOi: 26n * sol };
  assert.equal(marginRange(skewed, "short", 1).lower, sol);
  assert.equal(marginRange(skewed, "long", 1), null);
});

test("wallet funding calculates only the integer shortfall including the rounded fee", () => {
  const collateral = 10001n;
  const funded = { ...state, walletSol: 10008n, margin: { free: 10008n } };
  const quote = margin => openQuote({ ...funded, margin }, "short", collateral, 1);
  assert.equal(quote(null).openFee, 7n);
  assert.equal(quote(null).shortfall, 10008n);
  assert.equal(quote({ free: 10000n }).shortfall, 8n);
  assert.equal(quote(funded.margin).shortfall, 0n);
  assert.throws(() => openQuote({ ...funded, walletSol: 10007n, margin: null }, "short", collateral, 1), /Insufficient wallet SOL/);
});

test("an unobserved signature remains pending until strict finalized expiry and a final lookup", async () => {
  const pending = { signature: "test", lastValidBlockHeight: 100 };
  const connection = {
    getSignatureStatuses: async () => ({ value: [null] }),
    getBlockHeight: async commitment => { assert.equal(commitment, "finalized"); return 100; },
  };
  assert.deepEqual(await statusOf(connection, pending), { kind: "pending" });
  let read = 0;
  connection.getBlockHeight = async () => 101;
  connection.getSignatureStatuses = async () => ({ value: [++read === 2
    ? { slot: 5, confirmationStatus: "confirmed", err: null } : null] });
  assert.deepEqual(await statusOf(connection, pending), { kind: "pending" });
  connection.getSignatureStatuses = async () => ({ value: [null] });
  assert.deepEqual(await statusOf(connection, pending), { kind: "expired" });
});

test("Wallet Standard account selection validates the public key, signing feature and Devnet support", async () => {
  const { Keypair } = await import("@solana/web3.js");
  const { selectedAccount } = await import("../../apps/web/app/r07/live/wallet-provider.ts");
  const key = Keypair.generate().publicKey;
  const account = { address: key.toBase58(), publicKey: key.toBytes(),
    chains: ["solana:devnet"], features: ["solana:signTransaction"] };
  const wallet = { accounts: [account], chains: ["solana:devnet"] };
  assert.equal(selectedAccount(wallet, "solana:devnet"), account);
  assert.equal(selectedAccount(wallet, "solana:localnet"), account);
  assert.equal(selectedAccount(wallet, "solana:devnet", [{ ...account, address: Keypair.generate().publicKey.toBase58() }]), null);
  assert.equal(selectedAccount(wallet, "solana:devnet", [{ ...account, chains: ["solana:mainnet"] }]), null);
  assert.equal(selectedAccount(wallet, "solana:devnet", [{ ...account, features: ["solana:signAndSendTransaction"] }]), null);
});


test("economic review has a separate bounded consent window", () => {
  for (const ms of [0, 20_000, 60_000]) assert.doesNotThrow(() => assertTradeConsent(ms));
  for (const ms of [-1, 60_001, Infinity, NaN]) assert.throws(() => assertTradeConsent(ms), /review expired/);
});
