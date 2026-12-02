import { spawn } from "node:child_process";
import anchor from "@coral-xyz/anchor";
import { PublicKey, SYSVAR_CLOCK_PUBKEY, SystemProgram, Transaction } from "@solana/web3.js";
import { dardoEvents, marketAccounts, traderAccounts } from "../../packages/sdk/instructions.ts";
import { quote } from "../../packages/sdk/quote.ts";
import { helius, pause, requireCluster, sourceReader } from "../live/runtime.mjs";
import { AMM, WSOL } from "../live/pumpswap.mjs";
import { observeWindow } from "./window.mjs";
import { discover } from "../live/relay.mjs";
import { check, ID, DATA } from "./preflight.mjs";
import { ROLE_FLOORS, LP_AMOUNT, MARGIN_AMOUNT, TRADE_MARGIN } from "./manifest.mjs";

const bn = x => new anchor.BN(String(x));
const uint = x => BigInt(`0x${x.toString(16)}`);
const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, ID)[0];
const systemProgram = SystemProgram.programId;

export async function sourceCandidate(mint, signature, measure = false) {
  const source = helius("mainnet");
  await requireCluster(source);
  const reader = sourceReader(source.connection);
  const found = await discover(reader, mint, signature);
  check(found.sample.depth >= 10_000_000_000n && found.sample.timestamp - found.createdAt >= 3600n,
    "Pool fails the 5x depth or age floor");
  return { ...found, ...(measure ? { window:await observeWindow(reader,found.expected) } : {}) };
}

export async function confirmedWrite(rpc, payer, ix, signers, label) {
  check(rpc.genesis === "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", "Devnet sender required");
  const c = rpc.connection;
  const block = await c.getLatestBlockhash("confirmed");
  const tx = new Transaction({ ...block, feePayer: payer.publicKey }).add(ix);
  tx.sign(payer, ...signers.filter(key => !key.publicKey.equals(payer.publicKey)));
  const signature = await c.sendRawTransaction(tx.serialize(), { maxRetries: 2, preflightCommitment: "confirmed" });
  for (let i = 0; i < 16; i++) {
    const status = (await c.getSignatureStatuses([signature])).value[0];
    if (status?.err) throw new Error(`Rejected Devnet transaction: ${label}`);
    if (["confirmed", "finalized"].includes(status?.confirmationStatus)) {
      console.log(JSON.stringify({ label, signature, slot: status.slot, explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet` }));
      return signature;
    }
    await pause(750);
  }
  console.log(JSON.stringify({ label, pendingSignature: signature }));
  throw new Error("Confirmation pending. Rerun to reconcile state.");
}

export function smokeConserved(before, after, payoff, margin, reserve) {
  return after.free === before.free + payoff
    && before.locked === after.locked + margin && before.reserved === after.reserved + reserve;
}

export async function smoke(state, mint, migrationSignature) {
  check(state.deployment === "matching", "Deploy the reviewed program first");
  check(state.report.shortfall === 0, "Insufficient Devnet funds for initialization and smoke");
  const { rpc, client, roles } = state;
  const { connection: c } = rpc;
  const { expected, createdAt } = await sourceCandidate(mint, migrationSignature);
  const payer = roles.deployer.key;
  const owner = payer.publicKey;
  const admin = roles.admin.key.publicKey;
  const riskAuthority = roles.risk.key.publicKey;
  const publisher = roles.oracle.key.publicKey;
  const config = pda(Buffer.from("config"));
  const programData = DATA;
  const market = pda(Buffer.from("market"), mint.toBuffer(), WSOL.toBuffer(), Buffer.from([1, 0]));
  const vaults = marketAccounts(market, "live");
  const source = pda(Buffer.from("source-config"), market.toBuffer());
  const { book, lpVault, marginVault, feeVault, feed } = vaults;
  const { userMargin, position } = traderAccounts(market, owner, 0n);
  const lpPosition = pda(Buffer.from("lp-position"), market.toBuffer(), owner.toBuffer());
  const send = (label, ix, ...signers) => confirmedWrite(rpc, payer, ix, signers, label);
  const cod = client.program.coder.accounts;
  const ix = (name,args,accounts) => client.program.methods[name](...args).accountsStrict(accounts).instruction();
  async function load(name,key) {
    const raw = await c.getAccountInfo(key,"confirmed");
    if (!raw) return null;
    check(raw.owner.equals(ID), "Unexpected program account owner");
    return cod.decode(name,raw.data);
  }

  for (const [role, floor] of Object.entries(ROLE_FLOORS)) {
    const toPubkey = roles[role].key.publicKey;
    const balance = await c.getBalance(toPubkey, "confirmed");
    if (balance < floor) await send(`fund-${role}`, SystemProgram.transfer({ fromPubkey: owner, toPubkey, lamports: floor-balance }));
  }
  if (!await load("globalConfig",config)) await send("initialize-config", await ix("initializeConfig",
    [admin, riskAuthority, 100], { config, upgradeAuthority: roles.upgrade.key.publicKey, program: ID, programData, systemProgram }), roles.upgrade.key);
  const cfg = await load("globalConfig",config);
  check(cfg?.admin.equals(admin) && cfg.riskAuthority.equals(riskAuthority) && cfg.maxLeverage === 100, "GlobalConfig differs from approved roles");
  if (!await load("market",market)) await send("propose-market", await ix("proposeMarket",
    [mint,1], { config, market, proposer: owner, systemProgram }));
  if (!await load("marketBook",book)) await send("initialize-vaults-and-source",
    await client.initializeLiveMarket(market,admin,riskAuthority,{
      maxLeverage:10, pool:expected.pool,sourceProgram:AMM,publisher,createdAt,network:"mainnet",
    }),roles.admin.key,roles.risk.key);
  const registered = await load("sourceConfig",source);
  const bound = await load("priceFeed",feed);
  const marketBook = await load("marketBook",book);
  check(marketBook?.market.equals(market) && marketBook.config.equals(config) && marketBook.maxLeverage === 10
    && registered?.pool.equals(expected.pool) && registered.publisher.equals(publisher) && registered.market.equals(market)
    && registered.sourceProgram.equals(AMM) && registered.version === 1 && "mainnet" in registered.network
    && BigInt(registered.createdAt.toString()) === createdAt && bound?.publisher.equals(publisher) && bound.source.equals(source),
    "Existing market differs from the validated source");
  const marginAccounts = {book,userMargin,marginVault,owner,systemProgram};
  const lpAccounts = {book,lpPosition,lpVault,owner,systemProgram};
  if (!await load("userMargin",userMargin)) await send("initialize-margin", await ix("initializeUserMargin",[],{book,userMargin,owner,systemProgram}));
  if (!await load("lpPosition",lpPosition)) await send("initialize-lp", await ix("initializeLpPosition",[],{book,lpPosition,owner,systemProgram}));

  async function audit() {
    const { context, value } = await c.getMultipleAccountsInfoAndContext([book,userMargin,lpVault,marginVault,feeVault], "confirmed");
    check(value.every(a=>a?.owner.equals(ID)), "Missing custody account");
    const state = cod.decode("marketBook",value[0].data);
    const user = cod.decode("userMargin",value[1].data);
    const rent = BigInt(await c.getMinimumBalanceForRentExemption(40));
    const [physicalLp, physicalMargin, physicalFee] = value.slice(2).map(a=>BigInt(a.lamports)-rent);
    check(physicalLp >= uint(state.lpCapital) && physicalMargin >= uint(state.totalFree) + uint(state.totalLocked)
      && physicalFee >= uint(state.protocolFees) && uint(state.lpCapital) >= uint(state.reserved), "Custody reconciliation failed");
    return { slot: context.slot, free:uint(user.free), locked:uint(user.locked), reserved:uint(state.reserved), nonce:uint(user.nextNonce) };
  }
  let before = await audit();
  check(before.nonce <= 1n, "This market already has unrelated trader history");
  let trade = await load("tradePosition",position);
  if (before.nonce === 0n) {
    check(before.reserved === 0n && !trade, "Smoke requires a flat clean market at the first order");
    const lp = await load("lpPosition",lpPosition);
    if (lp.shares.isZero()) await send("deposit-lp",await ix("depositLp",[bn(LP_AMOUNT),bn(1)],lpAccounts));
    if (before.free < BigInt(MARGIN_AMOUNT)) await send("deposit-margin",
      await ix("depositMargin",[bn(BigInt(MARGIN_AMOUNT)-before.free)],marginAccounts));
  }
  if (before.nonce === 0n || trade) {
    const child = spawn(process.execPath, ["services/live/cli.mjs","relay",mint.toBase58(),migrationSignature],
      { stdio:"inherit" });
    try {
      async function price(opening) {
        const deadline = Date.now()+540_000;
        while (Date.now()<deadline && child.exitCode===null && child.signalCode===null) {
          const [priced, raw] = await Promise.all([load("priceFeed",feed),c.getAccountInfo(SYSVAR_CLOCK_PUBKEY)]);
          const clock=raw.data.readBigInt64LE(32);
          const age=clock-BigInt(priced.latest.timestamp.toString());
          if ((priced.status===1 || !opening && priced.status===2) && age>=0n && age<=10n) {
            return { mark:uint(priced.latest.markLo)|(uint(priced.latest.markHi)<<64n), sequence:uint(priced.latest.sequence),
              expiresAtSlot:raw.data.readBigUInt64LE(0)+30n };
          }
          await pause(5000);
        }
        throw new Error("No valid two-window oracle coverage in the smoke window");
      }
      if (!trade) {
        if (!(await load("marketBook",book)).active) {
          await price(true);
          await send("activate-market",await ix("activateMarket",[],{config,book,lpVault,feed,admin}),roles.admin.key);
        }
        const mark = await price(true);
        before = await audit();
        await send("open-long-5x",await client.open(market,owner,"long",BigInt(TRADE_MARGIN),5,{
          nonce:0n,sequence:mark.sequence,expiresAtSlot:mark.expiresAtSlot,limitPrice:mark.mark,maxOpenFee:3000n,
        },"live"));
        trade=await load("tradePosition",position);
        const after=await audit();
        check(trade && uint(trade.reserve)===4n*BigInt(TRADE_MARGIN)
          && after.reserved===before.reserved+uint(trade.reserve)
          && after.locked===before.locked+BigInt(TRADE_MARGIN) && after.free+BigInt(TRADE_MARGIN)+3000n===before.free,
          "Confirmed opening reserves or balances mismatch");
      }
      check("long" in trade.side && uint(trade.margin) === BigInt(TRADE_MARGIN) && trade.leverage === 5
        && trade.market.equals(market) && trade.userMargin.equals(userMargin), "Existing position differs from the smoke order");
      const mark=await price(false);
      const result=quote({margin:uint(trade.margin),leverage:BigInt(trade.leverage),entry:uint(trade.entry),mark:mark.mark,
        side:"long", permissionless:false,terms:{ cap:BigInt(trade.terms.cap),openBps:BigInt(trade.terms.openBps),
          closeBps:BigInt(trade.terms.closeBps),koBps:BigInt(trade.terms.koBps),rewardCap:uint(trade.terms.rewardCap) }});
      before=await audit();
      await send("close-long",await client.close(market,owner,0n,{
        sequence:mark.sequence,expiresAtSlot:mark.expiresAtSlot,minPayout:result.payout,
      },"live"));
      check(smokeConserved(before,await audit(),result.payout,uint(trade.margin),uint(trade.reserve)), "Confirmed settlement deltas mismatch");
    } finally { child.kill("SIGTERM"); }
  }

  // Reconcile prior confirmed closure on resume. A consumed nonce alone does not prove settlement.
  const receipts = await c.getSignaturesForAddress(position,{limit:8},"confirmed");
  let settlement;
  for (const receipt of receipts.filter(r=>!r.err)) {
    const tx=await c.getTransaction(receipt.signature,{commitment:"confirmed",maxSupportedTransactionVersion:0});
    if (!tx?.meta?.logMessages) continue;
    const recorded=[...dardoEvents(tx.meta.logMessages,client)].find(e=>e.name==="tradeSettled"
      && e.data.owner.equals(owner) && e.data.market.equals(market) && e.data.nonce.isZero());
    if (recorded) { settlement={...receipt,payout:uint(recorded.data.payout).toString()}; break; }
  }
  check(settlement && !await load("tradePosition",position),"No confirmed smoke settlement evidence");
  const final=await audit();
  check(final.locked===0n && final.reserved===0n,"Positions remain open");
  if (final.free>0n) await send("withdraw-margin",await ix("withdrawMargin",[bn(final.free)],marginAccounts));
  const lp=await load("lpPosition",lpPosition);
  if (!lp.shares.isZero()) await send("withdraw-lp",await ix("withdrawLp",[lp.shares,bn(1)],lpAccounts));
  const done=await audit();
  check(done.free===0n && done.locked===0n && done.reserved===0n,"Withdrawals not reconciled");
  console.log(JSON.stringify({smoke:"confirmed",market:market.toBase58(),slot:done.slot,payout:settlement.payout,
    settlement:settlement.signature,explorer:`https://explorer.solana.com/tx/${settlement.signature}?cluster=devnet`}));
}
