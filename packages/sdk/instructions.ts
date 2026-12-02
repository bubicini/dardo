import anchor, { type AnchorProvider, type IdlAccounts } from "@coral-xyz/anchor";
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

export function marketAccounts(market: PublicKey) {
  const key = market.toBytes();
  return {
    book: derive("market-book", key),
    lpVault: derive("lp-vault", key),
    marginVault: derive("margin-vault", key),
    feeVault: derive("fee-vault", key),
    feed: derive("fixture-feed", key),
  };
}

export function traderAccounts(market: PublicKey, owner: PublicKey, nonce: bigint) {
  const userMargin = derive("user-margin", market.toBytes(), owner.toBytes());
  return {
    userMargin,
    position: derive("position", userMargin.toBytes(), u64(nonce).toArrayLike(Buffer, "le", 8)),
  };
}

export function dardoInstructions(provider: Pick<AnchorProvider, "connection">) {
  const program = new anchor.Program<AdaptivePerps>(idl as unknown as AdaptivePerps, provider);
  const config = derive("config");
  const systemProgram = SystemProgram.programId;
  return {
    program,
    publishFixturePrice(market: PublicKey, authority: PublicKey, sequence: bigint, mark: bigint) {
      return program.methods.publishFixturePrice(u64(sequence), price(mark))
        .accountsStrict({ feed: marketAccounts(market).feed, authority }).instruction();
    },
    open(market: PublicKey, owner: PublicKey, side: Side, margin: bigint, leverage: number, intent: {
      nonce: bigint; sequence: bigint; expiresAtSlot: bigint; limitPrice: bigint; maxOpenFee: bigint;
    }) {
      if (!Number.isInteger(leverage) || leverage < 1 || leverage > 100) throw new RangeError("Invalid leverage");
      const direction = side === "long" ? { long: {} } : { short: {} };
      return program.methods.openPosition(direction, u64(margin), leverage, {
        nonce: u64(intent.nonce), sequence: u64(intent.sequence), expiresAtSlot: u64(intent.expiresAtSlot),
        limitPrice: price(intent.limitPrice), maxOpenFee: u64(intent.maxOpenFee),
      }).accountsStrict({ ...marketAccounts(market), ...traderAccounts(market, owner, intent.nonce),
        config, owner, rentPayer: owner, systemProgram }).instruction();
    },
    close(market: PublicKey, owner: PublicKey, nonce: bigint, intent: {
      sequence: bigint; expiresAtSlot: bigint; minPayout: bigint;
    }) {
      return program.methods.closePosition(u64(nonce), {
        sequence: u64(intent.sequence), expiresAtSlot: u64(intent.expiresAtSlot), minPayout: u64(intent.minPayout),
      }).accountsStrict({ ...marketAccounts(market), ...traderAccounts(market, owner, nonce),
        owner, actor: owner }).instruction();
    },
    settle(market: PublicKey, owner: PublicKey, nonce: bigint, actor: PublicKey) {
      return program.methods.settlePosition(u64(nonce)).accountsStrict({
        ...marketAccounts(market), ...traderAccounts(market, owner, nonce), owner, actor,
      }).instruction();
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
