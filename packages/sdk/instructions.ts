import * as anchor from "@coral-xyz/anchor";
import type { AnchorProvider, IdlAccounts } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import idl from "../idl/adaptive_perps.json" with { type: "json" };
import type { AdaptivePerps } from "../idl/adaptive_perps.ts";
import { PRICE_MAX, U64_MAX, type Side } from "./quote.ts";

export const DARDO_PROGRAM_ID = new PublicKey(idl.address);
export type DardoAccounts = IdlAccounts<AdaptivePerps>;

function u64(value: bigint) {
  if (value < 0n || value > U64_MAX) throw new RangeError("Expected unsigned 64-bit integer");
  return new anchor.BN(value.toString());
}

function price(value: bigint) {
  if (value < 1n || value > PRICE_MAX) throw new RangeError("Price is outside the V2 domain");
  return new anchor.BN(value.toString());
}

function derive(prefix: string, ...seeds: Uint8Array[]) {
  return PublicKey.findProgramAddressSync([Buffer.from(prefix), ...seeds], DARDO_PROGRAM_ID)[0];
}

export type SourceMode = "fixture" | "live" | "pilot";

export function pilotBudgetAddress(market: PublicKey) {
  return derive("pilot-budget-v1", market.toBytes());
}

function pilotBudgetMeta(market: PublicKey, mode: SourceMode, isWritable: boolean) {
  return mode === "pilot" ? [{ pubkey: pilotBudgetAddress(market), isSigner: false, isWritable }] : [];
}
export type SourceNetwork = "mainnet" | "devnet";

export function marketAccounts(market: PublicKey, mode: SourceMode = "fixture") {
  const key = market.toBytes();
  return {
    book: derive("market-book", key),
    lpVault: derive("lp-vault", key),
    marginVault: derive("margin-vault", key),
    feeVault: derive("fee-vault", key),
    feed: derive(mode === "fixture" ? "fixture-feed" : "price-feed", key),
  };
}

export function marginAddress(market: PublicKey, owner: PublicKey) {
  return derive("user-margin", market.toBytes(), owner.toBytes());
}

export function sessionAddress(userMargin: PublicKey) {
  return derive("session", userMargin.toBytes());
}

export function traderAccounts(market: PublicKey, owner: PublicKey, nonce: bigint) {
  const userMargin = marginAddress(market, owner);
  return {
    userMargin,
    position: derive("position", userMargin.toBytes(), u64(nonce).toArrayLike(Buffer, "le", 8)),
  };
}

type OpenIntent = {
  nonce: bigint; sequence: bigint; expiresAtSlot: bigint; limitPrice: bigint; maxOpenFee: bigint;
};
type CloseIntent = { sequence: bigint; expiresAtSlot: bigint; minPayout: bigint };
type Limits = {
  expiresAtSlot: bigint; maxMargin: bigint; maxNotional: bigint; budget: bigint;
  maxLeverage: number; maxOrders: number; allowOpen: boolean; allowClose: boolean;
};

function integer(value: number, min: number, max: number) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError("Integer outside instruction bounds");
  return value;
}

function timestamp(value: bigint) {
  if (value <= 0n || value >= (1n << 63n)) throw new RangeError("Invalid source timestamp");
  return new anchor.BN(value.toString());
}

function sourceNetwork(network: SourceNetwork) {
  return network === "mainnet" ? { mainnet: {} } : { devnet: {} };
}

function openArgs(side: Side, margin: bigint, leverage: number, intent: OpenIntent) {
  const direction = side === "long" ? { long: {} } : { short: {} };
  return [direction, u64(margin), integer(leverage, 1, 100), {
    nonce: u64(intent.nonce), sequence: u64(intent.sequence), expiresAtSlot: u64(intent.expiresAtSlot),
    limitPrice: price(intent.limitPrice), maxOpenFee: u64(intent.maxOpenFee),
  }] as const;
}

function closeArgs(nonce: bigint, intent: CloseIntent) {
  return [u64(nonce), {
    sequence: u64(intent.sequence), expiresAtSlot: u64(intent.expiresAtSlot), minPayout: u64(intent.minPayout),
  }] as const;
}

export function dardoInstructions(provider: Pick<AnchorProvider, "connection">) {
  const program = new anchor.Program<AdaptivePerps>(idl as unknown as AdaptivePerps, provider);
  const config = derive("config");
  const systemProgram = SystemProgram.programId;

  function manageSession(market: PublicKey, owner: PublicKey) {
    const userMargin = marginAddress(market, owner);
    return { userMargin, owner, session: sessionAddress(userMargin) };
  }

  function finish(market: PublicKey, owner: PublicKey, nonce: bigint, actor: PublicKey, mode: SourceMode) {
    return { ...marketAccounts(market, mode), ...traderAccounts(market, owner, nonce), owner, actor };
  }

  return {
    program,
    initializeLiveMarket(market: PublicKey, admin: PublicKey, riskAuthority: PublicKey, settings: {
      maxLeverage: number; pool: PublicKey; sourceProgram: PublicKey; publisher: PublicKey;
      createdAt: bigint; network: SourceNetwork;
    }) {
      const { pool, sourceProgram, publisher, createdAt, network } = settings;
      return program.methods.initializeLiveMarket(integer(settings.maxLeverage, 5, 10),
        pool, sourceProgram, publisher, timestamp(createdAt), sourceNetwork(network))
        .accountsStrict({
          ...marketAccounts(market, "live"), source: derive("source-config", market.toBytes()),
          config, market, admin, riskAuthority, systemProgram,
        }).instruction();
    },
    updatePrice(market: PublicKey, publisher: PublicKey, observation: {
      pool: PublicKey; sourceProgram: PublicKey; network: SourceNetwork; version: number; sourceSlot: bigint;
      timestamp: bigint; sequence: bigint; mark: bigint; depth: bigint; volatilityBps: number; sourceValid: boolean;
    }) {
      return program.methods.updatePrice({
        ...observation, network: sourceNetwork(observation.network), version: integer(observation.version, 1, 65535),
        sourceSlot: u64(observation.sourceSlot), timestamp: timestamp(observation.timestamp),
        sequence: u64(observation.sequence), mark: price(observation.mark), depth: u64(observation.depth),
        volatilityBps: integer(observation.volatilityBps, 0, 65535),
      }).accountsStrict({
        feed: marketAccounts(market, "live").feed, source: derive("source-config", market.toBytes()), publisher,
      }).instruction();
    },
    publishFixturePrice(market: PublicKey, authority: PublicKey, sequence: bigint, mark: bigint) {
      return program.methods.publishFixturePrice(u64(sequence), price(mark))
        .accountsStrict({ feed: marketAccounts(market).feed, authority }).instruction();
    },
    initializeSession(market: PublicKey, owner: PublicKey) {
      return program.methods.initializeSession()
        .accountsStrict({ ...manageSession(market, owner), systemProgram }).instruction();
    },
    authorizeSession(market: PublicKey, owner: PublicKey, generation: bigint, delegate: PublicKey, limits: Limits) {
      return program.methods.authorizeSession(u64(generation), delegate, {
        ...limits, expiresAtSlot: u64(limits.expiresAtSlot), maxMargin: u64(limits.maxMargin),
        maxNotional: u64(limits.maxNotional), budget: u64(limits.budget),
        maxLeverage: integer(limits.maxLeverage, 1, 100), maxOrders: integer(limits.maxOrders, 1, 0xffffffff),
      }).accountsStrict(manageSession(market, owner)).instruction();
    },
    revokeSession(market: PublicKey, owner: PublicKey, generation: bigint) {
      return program.methods.revokeSession(u64(generation)).accountsStrict(manageSession(market, owner)).instruction();
    },
    open(market: PublicKey, owner: PublicKey, side: Side, margin: bigint, leverage: number,
      intent: OpenIntent, mode: SourceMode = "fixture") {
      return program.methods.openPosition(...openArgs(side, margin, leverage, intent))
        .accountsStrict({ ...marketAccounts(market, mode), ...traderAccounts(market, owner, intent.nonce),
          config, owner, rentPayer: owner, systemProgram })
        .remainingAccounts(pilotBudgetMeta(market, mode, false)).instruction();
    },
    openDelegated(market: PublicKey, owner: PublicKey, delegate: PublicKey, rentPayer: PublicKey,
      generation: bigint, side: Side, margin: bigint, leverage: number, intent: OpenIntent, mode: SourceMode) {
      const trader = traderAccounts(market, owner, intent.nonce);
      return program.methods.openDelegated(...openArgs(side, margin, leverage, intent), u64(generation))
        .accountsStrict({
          trade: { ...marketAccounts(market, mode), ...trader, config, owner, rentPayer, systemProgram },
          actor: delegate, session: sessionAddress(trader.userMargin),
        }).remainingAccounts(pilotBudgetMeta(market, mode, false)).instruction();
    },
    close(market: PublicKey, owner: PublicKey, nonce: bigint, intent: CloseIntent, mode: SourceMode = "fixture") {
      return program.methods.closePosition(...closeArgs(nonce, intent))
        .accountsStrict(finish(market, owner, nonce, owner, mode))
        .remainingAccounts(pilotBudgetMeta(market, mode, true)).instruction();
    },
    closeDelegated(market: PublicKey, owner: PublicKey, delegate: PublicKey, generation: bigint,
      nonce: bigint, intent: CloseIntent, mode: SourceMode) {
      const trade = finish(market, owner, nonce, delegate, mode);
      return program.methods.closeDelegated(...closeArgs(nonce, intent), u64(generation))
        .accountsStrict({ trade, session: sessionAddress(trade.userMargin) })
        .remainingAccounts(pilotBudgetMeta(market, mode, true)).instruction();
    },
    settle(market: PublicKey, owner: PublicKey, nonce: bigint, actor: PublicKey, mode: SourceMode = "fixture") {
      return program.methods.settlePosition(u64(nonce)).accountsStrict(finish(market, owner, nonce, actor, mode))
        .remainingAccounts(pilotBudgetMeta(market, mode, true)).instruction();
    },
  };
}

/** Decode a Dardo event log using the generated Anchor IDL. */
export function dardoEvents(logs: string[], client: ReturnType<typeof dardoInstructions>) {
  return new anchor.EventParser(DARDO_PROGRAM_ID, client.program.coder).parseLogs(logs);
}

export function decodeDardoError(logs: string[]) {
  const error = anchor.AnchorError.parse(logs);
  return error ? {
    name: error.error.errorCode.code,
    number: error.error.errorCode.number,
    message: error.error.errorMessage,
  } : null;
}
