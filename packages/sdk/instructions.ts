import * as anchor from "@coral-xyz/anchor";
import type { AnchorProvider, IdlAccounts } from "@coral-xyz/anchor";
import { PublicKey, SystemProgram, TransactionInstruction, type AccountInfo } from "@solana/web3.js";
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

export type SourceMode = "fixture" | "live" | "dual";
export type SourceNetwork = "mainnet" | "devnet";

export function marketAccounts(market: PublicKey, mode: SourceMode = "fixture") {
  const key = market.toBytes();
  return {
    book: derive("market-book", key),
    lpVault: derive("lp-vault", key),
    marginVault: derive("margin-vault", key),
    feeVault: derive("fee-vault", key),
    feed: derive(mode === "dual" ? "dual-price-feed" : mode === "live" ? "price-feed" : "fixture-feed", key),
  };
}

export function marginAddress(market: PublicKey, owner: PublicKey) {
  return derive("user-margin", market.toBytes(), owner.toBytes());
}

export function sessionAddress(userMargin: PublicKey) {
  return derive("session", userMargin.toBytes());
}

export function reservedSessionAddress(userMargin: PublicKey,generation:bigint) {
  return derive("reserved-session",userMargin.toBytes(),u64(generation).toArrayLike(Buffer,"le",8));
}
export function lpAddress(market: PublicKey, owner: PublicKey) {
  return derive("lp-position", market.toBytes(), owner.toBytes());
}

export function traderAccounts(market: PublicKey, owner: PublicKey, nonce: bigint) {
  const userMargin = marginAddress(market, owner);
  return {
    userMargin,
    position: derive("position", userMargin.toBytes(), u64(nonce).toArrayLike(Buffer, "le", 8)),
  };
}

// Candidate ABI: legacy open prefix plus one u64 reserve and canonical
// policy account. Generated Anchor IDL parity must be checked before upgrade.
const reservedOpenTag = Buffer.from([125,214,26,208,11,210,41,171]);
const legacyOpenTag = Buffer.from([135,128,47,77,15,152,240,49]);
const profitPolicyTag = Buffer.from([231,117,26,223,19,76,149,146]);
const initializeProfitPolicyTag=Buffer.from([40,242,88,45,62,246,143,136]);
export function profitPolicyAddress(market: PublicKey) {
  return derive("profit-policy",market.toBytes());
}
export function decodeProfitPolicy(market: PublicKey, info: AccountInfo<Buffer> | null | undefined) {
  if (!info) return null;
  const d = Buffer.from(info.data);
  if (info.executable || !info.owner.equals(DARDO_PROGRAM_ID) || d.length !== 101 ||
      !d.subarray(0,8).equals(profitPolicyTag) || !d.subarray(8,40).equals(market.toBuffer()))
    throw new Error("Invalid profit policy account");
  const p = {maxPositionReserve:d.readBigUInt64LE(40),maxTotalReserved:d.readBigUInt64LE(48),
    maxPositionNotional:d.readBigUInt64LE(56),maxGrossOi:d.readBigUInt64LE(64),maxSkew:d.readBigUInt64LE(72),
    minDepth:d.readBigUInt64LE(80),minAge:d.readBigUInt64LE(88),maxVolatility:BigInt(d.readUInt16LE(96)),
    maxLeverage:d[98],utilization:BigInt(d.readUInt16LE(99))};
  if (!p.maxPositionReserve || p.maxPositionReserve>p.maxTotalReserved ||
      !p.maxPositionNotional || p.maxPositionNotional>1_000_000_000_000_000n ||
      p.maxPositionNotional>p.maxGrossOi || !p.maxSkew || p.maxSkew>p.maxGrossOi ||
      !p.minDepth || p.minAge<3600n || p.maxVolatility>500n || p.maxLeverage<1 || p.maxLeverage>100 ||
      p.utilization<1n || p.utilization>6000n) throw new Error("Invalid profit policy bounds");
  return p;
}
export type ProfitPolicyLimits = NonNullable<ReturnType<typeof decodeProfitPolicy>>;
export function decodeReservedOpen(bytes: Uint8Array) {
  const d = Buffer.from(bytes);
  if (!d.subarray(0,8).equals(reservedOpenTag)) return null;
  if (d.length !== 74 || d[8]>1 || d[17]<1 || d[17]>100 || !d.readBigUInt64LE(66))
    throw new Error("Invalid reserved opening");
  const intent = {nonce:d.readBigUInt64LE(18),sequence:d.readBigUInt64LE(26),
    expiresAtSlot:d.readBigUInt64LE(34),limitPrice:d.readBigUInt64LE(42)|(d.readBigUInt64LE(50)<<64n),
    maxOpenFee:d.readBigUInt64LE(58)};
  return {name:"openReservedPosition",data:{side:d[8]===0?{long:{}}:{short:{}},
    margin:d.readBigUInt64LE(9),leverage:d[17],intent,profitReserve:d.readBigUInt64LE(66)}};
}
export function decodeWalletClose(bytes: Uint8Array) {
  const d=Buffer.from(bytes);
  if (!d.subarray(0,8).equals(Buffer.from([202,56,227,17,91,3,21,87]))) return null;
  if (d.length!==40) throw new Error("Invalid wallet close");
  return {name:"closePositionToWallet",data:{nonce:d.readBigUInt64LE(8),intent:{
    sequence:d.readBigUInt64LE(16),expiresAtSlot:d.readBigUInt64LE(24),minPayout:d.readBigUInt64LE(32)}}};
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
    initializeMargin(market: PublicKey, owner: PublicKey) {
      return program.methods.initializeUserMargin()
        .accountsStrict({ book: marketAccounts(market).book, userMargin: marginAddress(market, owner), owner, systemProgram })
        .instruction();
    },
    changeMargin(market: PublicKey, owner: PublicKey, action: "deposit" | "withdraw", amount: bigint) {
      const { book, marginVault } = marketAccounts(market);
      const method = action === "deposit" ? program.methods.depositMargin : program.methods.withdrawMargin;
      return method(u64(amount)).accountsStrict({ book, marginVault, userMargin: marginAddress(market, owner), owner, systemProgram }).instruction();
    },
    initializeLp(market: PublicKey, owner: PublicKey) {
      return program.methods.initializeLpPosition()
        .accountsStrict({ book: marketAccounts(market).book, lpPosition: lpAddress(market, owner), owner, systemProgram })
        .instruction();
    },
    changeLp(market: PublicKey, owner: PublicKey, action: "deposit" | "withdraw", amount: bigint, minimum: bigint) {
      const { book, lpVault } = marketAccounts(market);
      const method = action === "deposit" ? program.methods.depositLp : program.methods.withdrawLp;
      return method(u64(amount), u64(minimum)).accountsStrict({ book, lpVault, lpPosition: lpAddress(market, owner), owner, systemProgram }).instruction();
    },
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
          config, owner, rentPayer: owner, systemProgram }).instruction();
    },
    initializeProfitPolicy(market: PublicKey, admin: PublicKey, riskAuthority: PublicKey, limits: ProfitPolicyLimits) {
      const bytes=Buffer.alloc(61);
      const values=[limits.maxPositionReserve,limits.maxTotalReserved,limits.maxPositionNotional,
        limits.maxGrossOi,limits.maxSkew,limits.minDepth,limits.minAge];
      values.forEach((value,index)=>bytes.writeBigUInt64LE(value,index*8));
      bytes.writeUInt16LE(Number(limits.maxVolatility),56);
      bytes[58]=integer(limits.maxLeverage,1,100);
      bytes.writeUInt16LE(Number(limits.utilization),59);
      // The policy decoder independently checks all serialized bounds.
      const policy=Buffer.concat([profitPolicyTag,market.toBuffer(),bytes]);
      decodeProfitPolicy(market,{data:policy,owner:DARDO_PROGRAM_ID,executable:false,lamports:0,rentEpoch:0});
      if(admin.equals(riskAuthority))throw new Error("Distinct governance signers required");
      return new TransactionInstruction({programId:DARDO_PROGRAM_ID,data:Buffer.concat([initializeProfitPolicyTag,bytes]),
        keys:[{pubkey:config,isSigner:false,isWritable:false},
          {pubkey:marketAccounts(market).book,isSigner:false,isWritable:true},
          {pubkey:profitPolicyAddress(market),isSigner:false,isWritable:true},
          {pubkey:admin,isSigner:true,isWritable:true},{pubkey:riskAuthority,isSigner:true,isWritable:false},
          {pubkey:systemProgram,isSigner:false,isWritable:false}]});
    },
    async updateProfitPolicy(market:PublicKey,admin:PublicKey,riskAuthority:PublicKey,expected:ProfitPolicyLimits,limits:ProfitPolicyLimits) {
      // Reuse the exact validated initialization encoding (without discriminator).
      const previous=this.initializeProfitPolicy(market,admin,riskAuthority,expected);
      const next=this.initializeProfitPolicy(market,admin,riskAuthority,limits);
      return new TransactionInstruction({programId:DARDO_PROGRAM_ID,data:Buffer.concat([
        Buffer.from([45,173,173,211,85,171,124,77]),previous.data.subarray(8),next.data.subarray(8)]),
        keys:[{pubkey:config,isSigner:false,isWritable:false},{pubkey:marketAccounts(market).book,isSigner:false,isWritable:false},
          {pubkey:profitPolicyAddress(market),isSigner:false,isWritable:true},{pubkey:admin,isSigner:true,isWritable:false},
          {pubkey:riskAuthority,isSigner:true,isWritable:false}]});
    },
    authorizeReservedSession(market:PublicKey,owner:PublicKey,generation:bigint,maxReserve:bigint,budget:bigint) {
      if(maxReserve<=0n || budget<maxReserve)throw new RangeError("Invalid reserve consent");
      const {userMargin,session}=manageSession(market,owner);
      const data=Buffer.alloc(32);data.set([78,36,35,124,250,11,42,77]);
      [generation,maxReserve,budget].forEach((n,i)=>data.writeBigUInt64LE(n,8+8*i));
      return new TransactionInstruction({programId:DARDO_PROGRAM_ID,data,keys:[
        {pubkey:userMargin,isSigner:false,isWritable:false},{pubkey:session,isSigner:false,isWritable:false},
        {pubkey:reservedSessionAddress(userMargin,generation),isSigner:false,isWritable:true},
        {pubkey:owner,isSigner:true,isWritable:true},{pubkey:systemProgram,isSigner:false,isWritable:false}]});
    },
    closeReservedSession(market:PublicKey,owner:PublicKey,generation:bigint) {
      const {userMargin,session}=manageSession(market,owner);
      const data=Buffer.alloc(16);data.set([1,41,45,217,139,114,78,100]);data.writeBigUInt64LE(generation,8);
      return new TransactionInstruction({programId:DARDO_PROGRAM_ID,data,keys:[
        {pubkey:userMargin,isSigner:false,isWritable:false},{pubkey:session,isSigner:false,isWritable:false},
        {pubkey:reservedSessionAddress(userMargin,generation),isSigner:false,isWritable:true},
        {pubkey:owner,isSigner:true,isWritable:true}]});
    },
    async openReserved(market: PublicKey, owner: PublicKey, side: Side, margin: bigint, leverage: number,
      intent: OpenIntent, profitReserve: bigint, mode: SourceMode = "live") {
      if (profitReserve<=0n || profitReserve>U64_MAX || margin+profitReserve>U64_MAX ||
          (side==="short" && profitReserve>margin*BigInt(leverage))) throw new RangeError("Invalid absolute profit reserve");
      const legacy = await program.methods.openPosition(...openArgs(side,margin,leverage,intent))
        .accountsStrict({ ...marketAccounts(market,mode), ...traderAccounts(market,owner,intent.nonce),
          config,owner,rentPayer:owner,systemProgram }).instruction();
      if (legacy.data.length!==66 || !legacy.data.subarray(0,8).equals(legacyOpenTag)) throw new Error("Unexpected opening ABI");
      const reserve=Buffer.alloc(8);reserve.writeBigUInt64LE(profitReserve);
      return new TransactionInstruction({programId:legacy.programId,
        keys:[...legacy.keys,{pubkey:profitPolicyAddress(market),isSigner:false,isWritable:false}],
        data:Buffer.concat([reservedOpenTag,legacy.data.subarray(8),reserve])});
    },
    openDelegated(market: PublicKey, owner: PublicKey, delegate: PublicKey, rentPayer: PublicKey,
      generation: bigint, side: Side, margin: bigint, leverage: number, intent: OpenIntent, mode: SourceMode) {
      const trader = traderAccounts(market, owner, intent.nonce);
      return program.methods.openDelegated(...openArgs(side, margin, leverage, intent), u64(generation))
        .accountsStrict({
          trade: { ...marketAccounts(market, mode), ...trader, config, owner, rentPayer, systemProgram },
          actor: delegate, session: sessionAddress(trader.userMargin),
        }).instruction();
    },
    async openReservedDelegated(market:PublicKey,owner:PublicKey,delegate:PublicKey,rentPayer:PublicKey,
      generation:bigint,side:Side,margin:bigint,leverage:number,intent:OpenIntent,profitReserve:bigint,mode:SourceMode="live") {
      const ownerIx=await this.openReserved(market,owner,side,margin,leverage,intent,profitReserve,mode);
      const legacy=await this.openDelegated(market,owner,delegate,rentPayer,generation,side,margin,leverage,intent,mode);
      const userMargin=marginAddress(market,owner),session=sessionAddress(userMargin);
      if(legacy.data.length!==74 || legacy.keys.length!==ownerIx.keys.length+1 ||
        !legacy.data.subarray(8,66).equals(ownerIx.data.subarray(8,66)) ||
        !legacy.keys.at(-2)?.pubkey.equals(session) || !legacy.keys.at(-1)?.pubkey.equals(delegate))
        throw new Error("Unexpected delegated opening ABI");
      const g=Buffer.alloc(8);g.writeBigUInt64LE(generation);
      return new TransactionInstruction({programId:DARDO_PROGRAM_ID,
        data:Buffer.concat([Buffer.from([224,5,176,161,140,122,149,209]),ownerIx.data.subarray(8),g]),
        keys:[...legacy.keys.slice(0,-2),{pubkey:profitPolicyAddress(market),isSigner:false,isWritable:false},
          legacy.keys.at(-2)!,{pubkey:reservedSessionAddress(userMargin,generation),isSigner:false,isWritable:true},legacy.keys.at(-1)!]});
    },
    close(market: PublicKey, owner: PublicKey, nonce: bigint, intent: CloseIntent, mode: SourceMode = "fixture") {
      return program.methods.closePosition(...closeArgs(nonce, intent))
        .accountsStrict(finish(market, owner, nonce, owner, mode)).instruction();
    },
    // Candidate additive ABI. Do not call against the existing deployed ELF.
    async closeToWallet(market: PublicKey, owner: PublicKey, nonce: bigint, intent: CloseIntent, mode: SourceMode = "live") {
      const legacy = await program.methods.closePosition(...closeArgs(nonce, intent))
        .accountsStrict(finish(market, owner, nonce, owner, mode)).instruction();
      const oldTag = Buffer.from([123,134,81,0,49,68,98,98]);
      if (legacy.data.length !== 40 || !legacy.data.subarray(0,8).equals(oldTag)) throw new Error("Unexpected closing ABI");
      return new TransactionInstruction({programId: legacy.programId, keys: legacy.keys,
        data: Buffer.concat([Buffer.from([202,56,227,17,91,3,21,87]),legacy.data.subarray(8)])});
    },
    closeDelegated(market: PublicKey, owner: PublicKey, delegate: PublicKey, generation: bigint,
      nonce: bigint, intent: CloseIntent, mode: SourceMode) {
      const trade = finish(market, owner, nonce, delegate, mode);
      return program.methods.closeDelegated(...closeArgs(nonce, intent), u64(generation))
        .accountsStrict({ trade, session: sessionAddress(trade.userMargin) }).instruction();
    },
    settle(market: PublicKey, owner: PublicKey, nonce: bigint, actor: PublicKey, mode: SourceMode = "fixture") {
      return program.methods.settlePosition(u64(nonce)).accountsStrict(finish(market, owner, nonce, actor, mode)).instruction();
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

export function encodeSignature(signature: Uint8Array) {
  return anchor.utils.bytes.bs58.encode(signature);
}
