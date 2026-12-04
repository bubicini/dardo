import { type AccountInfo, type Connection, PublicKey, SYSVAR_CLOCK_PUBKEY, SystemProgram } from "@solana/web3.js";
import {
  DARDO_PROGRAM_ID, dardoInstructions, lpAddress, marginAddress, marketAccounts, sessionAddress,
  traderAccounts, profitPolicyAddress, decodeProfitPolicy, type DardoAccounts,
} from "@adaptive-perps/sdk/instructions";
import { PRICE_MAX, type Side, type Terms } from "@adaptive-perps/sdk/quote";
import { marketIdentity } from "@adaptive-perps/sdk/market";
import { MINT, SOURCE_PROGRAM, verifyDevnet } from "./devnet.ts";
import { assessOracle, integer } from "./oracle.ts";
import { oracleMarkSeries } from "./oracle-mark-series.ts";
import { TCG_MINT, TCG_CREATED_AT, TCG_PUBLISHER, isTcgPolicy } from "./tcg-pilot.ts";

const [configKey, configBump] = PublicKey.findProgramAddressSync([Buffer.from("config")], DARDO_PROGRAM_ID);
const sysvarOwner = new PublicKey("Sysvar1111111111111111111111111111111111111");

function exactLamports(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("RPC balance exceeds supported precision.");
  return BigInt(value);
}

function terms(input: DardoAccounts["marketBook"]["terms"]): Terms {
  return {
    cap: BigInt(input.cap), openBps: BigInt(input.openBps), closeBps: BigInt(input.closeBps),
    koBps: BigInt(input.koBps), rewardCap: integer(input.rewardCap),
  };
}

function requireIdentity(condition: unknown): asserts condition {
  if (!condition) throw new Error("The Devnet market or account identity could not be verified.");
}

export class MarketNotRegistered extends Error {
  constructor() { super("No verified Devnet market registration was found."); }
}

export async function readTerminal(connection: Connection, owner: PublicKey | null, minContextSlot?: number, mint = MINT) {
  const { market: marketKey, bump: marketBump, source: sourceKey, pool } = marketIdentity(mint);
  const accounts = marketAccounts(marketKey, "live");
  await verifyDevnet(connection);
  const coder = dardoInstructions({ connection }).program.coder.accounts;
  function decode<K extends keyof DardoAccounts>(kind: K, info: AccountInfo<Buffer> | null | undefined) {
    requireIdentity(info && !info.executable && info.owner.equals(DARDO_PROGRAM_ID));
    return coder.decode<DardoAccounts[K]>(kind, info.data);
  }

  const userKey = owner && marginAddress(marketKey, owner);
  const traderKeys = owner && userKey ? [owner, userKey, lpAddress(marketKey, owner), sessionAddress(userKey)] : [];
  const before = userKey ? await connection.getAccountInfoAndContext(userKey, { commitment: "confirmed", minContextSlot }) : null;
  if (before && minContextSlot !== undefined) requireIdentity(before.context.slot >= minContextSlot);
  const listed = userKey ? await connection.getProgramAccounts(DARDO_PROGRAM_ID, {
    commitment: "confirmed", withContext: true, minContextSlot: before?.context.slot,
    filters: [
      { memcmp: coder.memcmp("tradePosition") },
      { memcmp: { offset: 8, bytes: marketKey.toBase58() } },
      { memcmp: { offset: 40, bytes: userKey.toBase58() } },
    ],
  }) : null;
  if (listed && before) requireIdentity(listed.context.slot >= before.context.slot);
  const floor = listed?.context.slot ?? minContextSlot;
  const explicitProfit = process.env.DARDO_EXPLICIT_PROFIT_REVIEW === "1";
  const pilotEnabled = explicitProfit && process.env.DARDO_DEVNET_100X_PILOT === "1" && mint.equals(MINT);
  const [{ context, value }, vaultRent] = await Promise.all([
    connection.getMultipleAccountsInfoAndContext([
      marketKey, configKey, accounts.book, sourceKey, accounts.feed, accounts.lpVault, accounts.marginVault,
      accounts.feeVault, SYSVAR_CLOCK_PUBKEY, ...traderKeys,
      ...(explicitProfit ? [profitPolicyAddress(marketKey)] : []),
    ], { commitment: "confirmed", minContextSlot: floor }),
    connection.getMinimumBalanceForRentExemption(40, "confirmed"),
  ]);
  if (floor !== undefined) requireIdentity(context.slot >= floor);
  const [marketInfo, configInfo, bookInfo, sourceInfo, feedInfo, lpVault, marginVault, feeVault, clock, walletInfo, marginInfo, lpInfo, sessionInfo] = explicitProfit ? value.slice(0,-1) : value;
  if (!bookInfo && !sourceInfo && !feedInfo && !lpVault && !marginVault && !feeVault) throw new MarketNotRegistered();
  const market = decode("market", marketInfo);
  const config = decode("globalConfig", configInfo);
  const book = decode("marketBook", bookInfo);
  const source = decode("sourceConfig", sourceInfo);
  const feed = decode("priceFeed", feedInfo);
  requireIdentity(market.bump === marketBump && config.bump === configBump &&
    market.version === 1 && market.config.equals(configKey) && market.baseMint.equals(mint) &&
    book.market.equals(marketKey) && book.config.equals(configKey) && book.maxLeverage >= 5 && (book.maxLeverage <= 10 || (pilotEnabled && book.maxLeverage === 100 && book.terms.cap === 0)) &&
    source.market.equals(marketKey) && source.pool.equals(pool) &&
    source.sourceProgram.equals(SOURCE_PROGRAM) && !source.publisher.equals(PublicKey.default) &&
    "mainnet" in source.network && source.version === 1 && feed.market.equals(marketKey) &&
    feed.source.equals(sourceKey) && feed.publisher.equals(source.publisher) &&
    integer(feed.sourceCreatedAt) === integer(source.createdAt));
  requireIdentity(clock && clock.owner.equals(sysvarOwner) && clock.data.length === 40);
  const slot = clock.data.readBigUInt64LE(0);
  const now = clock.data.readBigInt64LE(32);
  requireIdentity(slot <= BigInt(context.slot) && BigInt(context.slot) - slot <= 32n);
  const oracle = assessOracle(feed, now);
  const pilot = pilotEnabled && book.maxLeverage === 100 && book.terms.cap === 0;
  const sourceCap = pilot && oracle.status === "Active" && oracle.volatility <= 25n &&
    (oracle.spotFast ?? 65535n) <= 10n && (oracle.fastSlow ?? 65535n) <= 20n ? 100 : 10;

  const capital = integer(book.lpCapital);
  const reserved = integer(book.reserved);
  const totalFree = integer(book.totalFree);
  const totalLocked = integer(book.totalLocked);
  const rent = exactLamports(vaultRent);
  requireIdentity(rent > 0n);
  for (const [info, liability] of [[lpVault, capital], [marginVault, totalFree + totalLocked],
    [feeVault, integer(book.protocolFees)]] as const) {
    requireIdentity(decode("nativeVault", info).market.equals(marketKey));
    requireIdentity(info && exactLamports(info.lamports) >= rent + liability);
  }
  requireIdentity(reserved <= capital);
  const profitPolicy=explicitProfit ? decodeProfitPolicy(marketKey,value.at(-1)) : null;
  const secondaryPilot=explicitProfit && process.env.DARDO_PRIVATE_RPC==="1" && process.env.DARDO_DEVNET_TCG_PILOT==="1" && mint.toBase58()===TCG_MINT && book.maxLeverage===10 && book.terms.cap===0 && source.publisher.toBase58()===TCG_PUBLISHER && integer(source.createdAt)===TCG_CREATED_AT && isTcgPolicy(profitPolicy);
  const base = {
    mint: mint.toBase58(), market: marketKey.toBase58(), slot, clockTime: now, context: context.slot, oracle, oraclePublisher: source.publisher.toBase58(),
    owner: owner?.toBase58() ?? null, capital, reserved,
    shares: integer(book.totalShares), longOi: integer(book.longOi), shortOi: integer(book.shortOi),
    active: book.active, cap: Math.min(config.maxLeverage, book.maxLeverage, sourceCap),
    pilot, secondaryPilot,
    walletClose: process.env.DARDO_PRIVATE_RPC === "1" && process.env.DARDO_WALLET_CLOSE_CANDIDATE === "1",
    oracleMarks: oracleMarkSeries(feed,now,PRICE_MAX),
    terms: terms(book.terms),
    ...(explicitProfit && {profitPolicy}),
  };

  const margin = marginInfo ? decode("userMargin", marginInfo) : null;
  const lp = lpInfo ? decode("lpPosition", lpInfo) : null;
  const session = sessionInfo ? decode("sessionGrant", sessionInfo) : null;
  const earlierMargin = before?.value ? decode("userMargin", before.value) : null;
  // An open increments the nonce and a close decreases locked margin. Those
  // fields bracket the position scan so a changing set cannot appear coherent.
  if (Boolean(earlierMargin) !== Boolean(margin) ||
      (earlierMargin && margin && (!earlierMargin.nextNonce.eq(margin.nextNonce) || !earlierMargin.locked.eq(margin.locked)))) {
    throw new Error("The position set changed during reconciliation. Refresh before retrying.");
  }
  for (const account of [margin, lp]) {
    if (account) requireIdentity(owner && account.owner.equals(owner) && account.market.equals(marketKey));
  }
  if (session) requireIdentity(userKey && session.userMargin.equals(userKey));
  if (walletInfo) requireIdentity(walletInfo.owner.equals(SystemProgram.programId) && !walletInfo.executable && !walletInfo.data.length);

  const trades = (listed?.value ?? []).map(({ pubkey: address, account }) => {
    const position = decode("tradePosition", account);
    const nonce = integer(position.nonce);
    requireIdentity(owner && userKey && margin && nonce < integer(margin.nextNonce) &&
      position.market.equals(marketKey) && position.userMargin.equals(userKey) &&
      address.equals(traderAccounts(marketKey, owner, nonce).position));
    const side: Side = "long" in position.side ? "long" : "short";
    return { nonce, side, margin: integer(position.margin), entry: integer(position.entry),
      notional: integer(position.notional), leverage: position.leverage, terms: terms(position.terms),
      ...(position.terms.cap === 0 && { profitReserve: integer(position.reserve) }) };
  });
  const locked = margin ? integer(margin.locked) : 0n;
  requireIdentity(trades.reduce((sum, position) => sum + position.margin, 0n) === locked);
  return { ...base, trades,
    walletSol: owner ? exactLamports(walletInfo?.lamports ?? 0) : null,
    margin: margin && { free: integer(margin.free), locked, nonce: integer(margin.nextNonce) },
    lpShares: lp && integer(lp.shares),
    session: session && { generation: integer(session.generation), delegate: session.delegate.toBase58(),
      active: session.active, expires: integer(session.limits.expiresAtSlot) },
  };
}

export type TerminalState = Awaited<ReturnType<typeof readTerminal>>;
