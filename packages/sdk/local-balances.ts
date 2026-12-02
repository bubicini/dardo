import { Program, type IdlAccounts } from "@coral-xyz/anchor";
import { Connection, PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import idl from "../idl/adaptive_perps.json";
import type { AdaptivePerps } from "../idl/adaptive_perps";
import { marketAccounts, marginAddress, sessionAddress } from "./instructions.ts";

type Accounts = IdlAccounts<AdaptivePerps>;
const connection = new Connection("http://127.0.0.1:3899", "confirmed");
// The generated Anchor type describes the camel-cased IDL used by Program.
const program = new Program<AdaptivePerps>(idl as unknown as AdaptivePerps, { connection });
const { programId, coder } = program;

export async function readLocalBalances(marketAddress: string, ownerAddress: string) {
  const market = new PublicKey(marketAddress);
  const owner = new PublicKey(ownerAddress);
  const { book, feed: fixtureFeed } = marketAccounts(market);
  const { feed: liveFeed } = marketAccounts(market, "live");
  const margin = marginAddress(market, owner);
  const { context, value: [bookAccount, marginAccount, grantAccount, fixtureAccount, liveAccount, clock] } =
    await connection.getMultipleAccountsInfoAndContext(
      [book, margin, sessionAddress(margin), fixtureFeed, liveFeed, SYSVAR_CLOCK_PUBKEY], "confirmed",
    );
  if (!bookAccount?.owner.equals(programId) || !marginAccount?.owner.equals(programId)) {
    throw new Error("Market or margin account is unavailable");
  }
  const state = coder.accounts.decode<Accounts["marketBook"]>("marketBook", bookAccount.data);
  const user = coder.accounts.decode<Accounts["userMargin"]>("userMargin", marginAccount.data);
  if (!state.market.equals(market) || !user.market.equals(market) || !user.owner.equals(owner)) {
    throw new Error("Account identity does not match");
  }
  const capital = BigInt(`0x${state.lpCapital.toString(16)}`);
  const reserved = BigInt(`0x${state.reserved.toString(16)}`);
  const grant = grantAccount?.owner.equals(programId)
    ? coder.accounts.decode<Accounts["sessionGrant"]>("sessionGrant", grantAccount.data) : null;
  if (grant && !grant.userMargin.equals(margin)) throw new Error("Session does not match the trader");
  const live = liveAccount?.owner.equals(programId)
    ? coder.accounts.decode<Accounts["priceFeed"]>("priceFeed", liveAccount.data) : null;
  const fixture = fixtureAccount?.owner.equals(programId)
    ? coder.accounts.decode<Accounts["fixtureFeed"]>("fixtureFeed", fixtureAccount.data) : null;
  if (live && !live.market.equals(market) || fixture && !fixture.market.equals(market)) {
    throw new Error("Feed does not match the market");
  }
  const now = clock?.data.readBigInt64LE(32);
  const stale = (timestamp: { toString(): string }) => {
    const ts = BigInt(timestamp.toString());
    return now === undefined || now < ts || now - ts > 15n;
  };
  const status = live ? live.latest.sequence.isZero() ? "WARMUP"
    : stale(live.receivedAt) || stale(live.latest.timestamp) ? "HALTED · stale"
    : ["WARMUP", "ACTIVE", "REDUCE_ONLY", "HALTED"][live.status] ?? "HALTED"
    : fixture ? fixture.sequence.isZero() ? "WARMUP"
      : stale(fixture.receivedAt) ? "HALTED · stale" : "Fixture mark available" : "Unavailable";
  const expiry = grant ? BigInt(`0x${grant.limits.expiresAtSlot.toString(16)}`) : null;
  return {
    fixture: Boolean(fixture),
    status,
    grant: grant && expiry !== null ? {
      active: grant.active, expired: expiry <= BigInt(context.slot), expiry,
      delegate: grant.delegate.toBase58(), generation: BigInt(`0x${grant.generation.toString(16)}`),
      spent: BigInt(`0x${grant.spent.toString(16)}`),
      budget: BigInt(`0x${grant.limits.budget.toString(16)}`),
      orders: grant.orders, maxOrders: grant.limits.maxOrders,
      allowOpen: grant.limits.allowOpen, allowClose: grant.limits.allowClose,
    } : null,
    slot: context.slot,
    capital,
    reserved,
    available: capital - reserved,
    marginFree: BigInt(`0x${user.free.toString(16)}`),
    marginLocked: BigInt(`0x${user.locked.toString(16)}`),
    fees: BigInt(`0x${state.protocolFees.toString(16)}`),
    lpLocked: !state.longOi.isZero() || !state.shortOi.isZero() || !state.reserved.isZero(),
  };
}
