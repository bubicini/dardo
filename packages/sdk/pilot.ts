import { BN, Program, type AnchorProvider } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import idl from "../idl/pilot/adaptive_perps.json" with { type: "json" };
import type { AdaptivePerps } from "../idl/pilot/adaptive_perps.ts";
import { DARDO_PROGRAM_ID, dardoInstructions, marketAccounts, pilotBudgetAddress } from "./instructions.ts";
import { MAX_NOTIONAL, MIN_MARGIN, U64_MAX } from "./quote.ts";

export const PILOT_MARKET_VERSION = 3;
const SOURCE_VERSION = 2;
const derive = (name: string, ...keys: PublicKey[]) => PublicKey.findProgramAddressSync(
  [Buffer.from(name), ...keys.map(key => key.toBuffer())], DARDO_PROGRAM_ID,
)[0];
const accountInteger = (value: bigint) => {
  if (value < 0n || value > U64_MAX) throw new RangeError("Expected an unsigned 64-bit integer");
  return new BN(value.toString());
};

export function pilotInstructions(provider: Pick<AnchorProvider, "connection">) {
  const program = new Program<AdaptivePerps>(idl as unknown as AdaptivePerps, provider);
  const config = derive("config");
  const envelope = derive("pilot-global-v1");
  const systemProgram = SystemProgram.programId;
  const client = dardoInstructions(provider);
  return {
    program,
    envelope,
    initializeEnvelope(cap: bigint, admin: PublicKey, riskAuthority: PublicKey) {
      return program.methods.initializePilotEnvelope(accountInteger(cap))
        .accountsStrict({ config, envelope, admin, riskAuthority, systemProgram }).instruction();
    },
    initializeMarket(market: PublicKey, admin: PublicKey, riskAuthority: PublicKey,
      publisher: PublicKey, cap: bigint, capital: bigint) {
      return program.methods.initializePilotMarket(accountInteger(cap), accountInteger(capital), publisher)
        .accountsStrict({
          venue: { ...marketAccounts(market, "pilot"), source: derive("source-config", market),
            config, market, admin, riskAuthority, systemProgram },
          systemProgram, envelope, budget: pilotBudgetAddress(market),
          sponsorPosition: derive("lp-position", market, admin),
        }).instruction();
    },
    publishSyntheticPrice(market: PublicKey, publisher: PublicKey, observation: {
      sourceSlot: bigint; timestamp: bigint; sequence: bigint; mark: bigint;
      volatilityBps?: number; sourceValid?: boolean;
    }) {
      return client.updatePrice(market, publisher, {
        ...observation, pool: market, sourceProgram: DARDO_PROGRAM_ID, network: "devnet",
        version: SOURCE_VERSION, depth: 1n, volatilityBps: observation.volatilityBps ?? 0,
        sourceValid: observation.sourceValid ?? true,
      });
    },
  };
}

export function pilotCapacity(input: {
  capital: bigint; cap: bigint; spent: bigint; reserved: bigint;
  uncertaintyBps: number; globalMax: number; marketMax: number; leverage: number;
}) {
  const { capital, cap, spent, reserved, uncertaintyBps, globalMax, marketMax, leverage } = input;
  if ([capital, cap, spent, reserved].some(value => value < 0n || value > U64_MAX)
      || !Number.isInteger(uncertaintyBps) || uncertaintyBps < 0 || uncertaintyBps > 65535
      || [globalMax, marketMax, leverage].some(value => !Number.isInteger(value) || value < 1 || value > 100)) {
    throw new RangeError("Invalid pilot capacity input");
  }
  const lifetime = cap - spent;
  const simultaneous = capital * 6_000n / 10_000n;
  const available = (lifetime < simultaneous ? lifetime : simultaneous) - reserved;
  const leverageCeiling = Math.min(globalMax, marketMax, 100, Math.floor(2500 / Math.max(1, uncertaintyBps)));
  const maxNotionalMargin = MAX_NOTIONAL / BigInt(leverage);
  const maxReserveMargin = available >= 0n && leverage <= leverageCeiling ? available / 4n : 0n;
  const maxMargin = maxReserveMargin < maxNotionalMargin ? maxReserveMargin : maxNotionalMargin;
  return { leverageCeiling, maxMargin: maxMargin >= MIN_MARGIN ? maxMargin : 0n };
}
