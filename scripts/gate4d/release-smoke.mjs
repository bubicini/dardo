import { BN, utils } from "@coral-xyz/anchor";
import { PublicKey, SYSVAR_CLOCK_PUBKEY, SystemProgram, VersionedTransaction } from "@solana/web3.js";
import { dardoInstructions, marginAddress, marketAccounts, pilotBudgetAddress, traderAccounts } from "../../packages/sdk/instructions.ts";
import { pilotInstructions } from "../../packages/sdk/pilot.ts";
import { quote, U64_MAX } from "../../packages/sdk/quote.ts";
import { check, ID } from "../../services/deploy/preflight.mjs";
import { pause } from "../../services/live/runtime.mjs";
import { submit, message } from "./release-loader.mjs";
import { confirmRecoveryPrice } from "./recovery-confirm.mjs";

const SYSTEM = SystemProgram.programId;
const QUOTE = new PublicKey("So11111111111111111111111111111111111111112");
const MARK = 10n ** 18n;
const MARGIN = 2_000_000n;
const DEPOSIT = 10_000_000n;
const CAPITAL = 100_000_000n;
const CAP = 40_000_000n;
const bn = n => new BN(n.toString());
const toInt = n => BigInt(n.toString());
const pda = (seed, ...parts) => PublicKey.findProgramAddressSync([Buffer.from(seed), ...parts], ID)[0];
export const demo = { CAPITAL: Number(CAPITAL), DEPOSIT: Number(DEPOSIT),
  adminAccounts: ["market", "pilotEnvelope", "pilotBudget", "marketBook", "sourceConfig", "priceFeed", "lpPosition",
    "nativeVault", "nativeVault", "nativeVault"] };

export async function replayDemo(connection, roles, drain = false) {
  const { admin, risk, publisher, trader, keeper } = Object.fromEntries(
    Object.entries(roles).map(([name, role]) => [name, role.key]));
  const provider = { connection };
  const sdk = dardoInstructions(provider);
  const pilot = pilotInstructions(provider);
  const program = pilot.program;
  const config = pda("config");
  // The dedicated publisher's public key serves as a demo identifier, not a real mint.
  const market = pda("market", publisher.publicKey.toBuffer(), QUOTE.toBuffer(), Buffer.from([3, 0]));
  const { book, feed, lpVault, marginVault, feeVault } = marketAccounts(market, "pilot");
  const budget = pilotBudgetAddress(market);
  const source = pda("source-config", market.toBuffer());
  const position = nonce => traderAccounts(market, trader.publicKey, nonce).position;
  const signer = a => a.publicKey;
  const lp = { book, lpVault, lpPosition: pda("lp-position", market.toBuffer(), signer(admin).toBuffer()),
    owner: signer(admin), systemProgram: SYSTEM };
  const traderMargin = { book, marginVault, userMargin: marginAddress(market, signer(trader)),
    owner: signer(trader), systemProgram: SYSTEM };
  const read = async (name, key) => {
    const a = await connection.getAccountInfo(key, "confirmed");
    if (!a) return null;
    check(a.owner.equals(ID), "Pilot account owner mismatch");
    return program.coder.accounts.decode(name, a.data);
  };
  const ix = (name, args, accounts) => program.methods[name](...args).accountsStrict(accounts).instruction();
  const send = (label, instruction, actor, extra = []) =>
    submit(connection, instruction, [actor, ...extra], "synthetic-" + label, signer(actor));
  const cfg = await read("globalConfig", config);
  check(cfg?.admin.equals(signer(admin)) && cfg.riskAuthority.equals(signer(risk)) && cfg.maxLeverage === 100,
    "GlobalConfig does not support the approved replay setup");
  const bookBefore = await read("marketBook", book);
  if (!drain) {
    check(!bookBefore && !await read("pilotEnvelope", pilot.envelope), "Demo began earlier; use drain, do not restart");
    const init = [
      await ix("proposeMarket", [signer(publisher), 3], { config, market, proposer: signer(admin), systemProgram: SYSTEM }),
      await pilot.initializeEnvelope(CAP, signer(admin), signer(risk)),
      await pilot.initializeMarket(market, signer(admin), signer(risk), signer(publisher), CAP, CAPITAL),
    ];
    await send("initialize", init, admin, [risk]);
  } else if (!bookBefore) {
    if (await read("pilotEnvelope", pilot.envelope)) throw new Error("Envelope exists without a complete demo; leave sealed and restore only after reconciliation");
    return { market: market.toBase58(), state: "absent" };
  }
  const identity = await read("sourceConfig", source);
  check(identity?.market.equals(market) && identity.publisher.equals(signer(publisher)) &&
    identity.pool.equals(market) && identity.sourceProgram.equals(ID) && identity.version === 2 &&
    "devnet" in identity.network && (await read("marketBook", book)).maxLeverage === 0, "Synthetic source isolation failed");

  async function publish(mark) {
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      const { context, value: [clock, account] } = await connection.getMultipleAccountsInfoAndContext(
        [SYSVAR_CLOCK_PUBKEY, feed], "confirmed");
      check(clock?.data.length >= 40 && account?.owner.equals(ID), "Price or Clock unavailable");
      const state = program.coder.accounts.decode("priceFeed", account.data);
      check(state.padding === 1 && state.market.equals(market), "Not an experimental feed");
      const now = clock.data.readBigInt64LE(32);
      if (now >= toInt(state.latest.timestamp) + 5n && BigInt(context.slot) > toInt(state.sourceSlot)) {
        const sequence = toInt(state.latest.sequence) + 1n;
        const instruction = await pilot.publishSyntheticPrice(market, signer(publisher), {
          sourceSlot: BigInt(context.slot), timestamp: now, sequence, mark,
        });
        if (!drain) return send("price", instruction, publisher);
        // Only the existing synthetic recovery mark can be republished. No new
        // positions or financial instructions use this retry path.
        const existingMark = (toInt(state.latest.markHi) << 64n) + toInt(state.latest.markLo);
        check(existingMark === mark, "Recovery mark changed");
        const sampledAt = Date.now();
        const block = await connection.getLatestBlockhash({commitment:"confirmed",minContextSlot:context.slot});
        const tx = new VersionedTransaction(message(block.blockhash,[instruction],signer(publisher)));
        const simulation = await connection.simulateTransaction(tx,{sigVerify:false,commitment:"confirmed",minContextSlot:context.slot});
        if (simulation.value.err !== null) {
          console.error(JSON.stringify({label:"recovery-price-simulation",err:simulation.value.err}));
          throw Error("Recovery price simulation rejected");
        }
        tx.sign([publisher]);
        const signature = utils.bytes.bs58.encode(tx.signatures[0]);
        const bytes = tx.serialize();
        console.log(JSON.stringify({label:"recovery-price",signature,sequence:sequence.toString(),lastValidBlockHeight:block.lastValidBlockHeight}));
        const result = await confirmRecoveryPrice({
          signature,lastValidBlockHeight:block.lastValidBlockHeight,resendUntil:sampledAt+8000,
          readStatus:async sig=>(await connection.getSignatureStatuses([sig],{searchTransactionHistory:true})).value[0],
          readHeight:()=>connection.getBlockHeight("finalized"),sleep:pause,
          broadcast:()=>connection.sendRawTransaction(bytes,{maxRetries:0,skipPreflight:false,preflightCommitment:"confirmed",minContextSlot:context.slot}),
          report:event=>console.log(JSON.stringify({label:"recovery-price-transport",signature,event}))
        });
        if (result.kind === "expired") {
          const finalizedSlot = await connection.getSlot("finalized");
          const fresh = await connection.getAccountInfo(feed,{commitment:"finalized",minContextSlot:finalizedSlot});
          check(fresh?.owner.equals(ID),"Expired recovery feed unavailable");
          const latest = program.coder.accounts.decode("priceFeed",fresh.data).latest;
          check(toInt(latest.sequence) === sequence-1n &&
            ((toInt(latest.markHi)<<64n)+toInt(latest.markLo)) === mark,
            "Expired recovery price changed the finalized feed; inspect before resuming");
          console.log(JSON.stringify({label:"recovery-price-expired",signature}));
          return result;
        }
        const fresh = await connection.getAccountInfo(feed,{commitment:"confirmed",minContextSlot:result.slot});
        check(fresh?.owner.equals(ID),"Confirmed recovery feed unavailable");
        const latest = program.coder.accounts.decode("priceFeed",fresh.data).latest;
        check(toInt(latest.sequence)===sequence && ((toInt(latest.markHi)<<64n)+toInt(latest.markLo))===mark,
          "Confirmed recovery feed mismatch");
        console.log(JSON.stringify({label:"recovery-price-confirmed",...result,sequence:sequence.toString()}));
        return result;
      }
      await pause(1000);
    }
    throw new Error("Replay clock stalled");
  }
  const pauseBook = async () => {
    if ((await read("marketBook", book)).active) {
      await send("pause", await ix("pauseMarket", [], { config, book, authority: signer(admin) }), admin);
    }
  };
  const current = async () => {
    const state = await read("priceFeed", feed);
    return { sequence: toInt(state.latest.sequence), expiresAtSlot: U64_MAX, minPayout: 0n };
  };
  const close = async nonce => send("voluntary-close", await sdk.close(market, signer(trader), nonce, await current(), "pilot"), trader);
  const warm = async mark => {
    const maximum = drain ? 200 : 72;
    for (let i = 0; i < maximum; i++) {
      const result = await publish(mark);
      if (drain && result.kind === "expired") continue;
      if (drain) {
        const {value:[clock,account]} = await connection.getMultipleAccountsInfoAndContext(
          [SYSVAR_CLOCK_PUBKEY,feed], {commitment:"confirmed",minContextSlot:result.slot});
        check(clock?.data.length===40 && account?.owner.equals(ID),"Recovery readiness unavailable");
        const state = program.coder.accounts.decode("priceFeed",account.data);
        const age = clock.data.readBigInt64LE(32)-toInt(state.latest.timestamp);
        if (state.status===1 && age>=0n && age<=5n) return;
      } else if (i >= 62 && (await read("priceFeed", feed)).status === 1) return;
    }
    throw new Error("Replay TWAP did not become active within the bounded window");
  };
  const vaultCash = async () => (await connection.getMultipleAccountsInfo([lpVault, marginVault, feeVault], "confirmed"))
    .reduce((sum, account) => sum + BigInt(account.lamports), 0n);
  if (!drain) {
    await send("margin-account", await ix("initializeUserMargin", [], {
      book, userMargin: traderMargin.userMargin, owner: signer(trader), systemProgram: SYSTEM,
    }), trader);
    const deposit = await ix("depositMargin", [bn(DEPOSIT)], traderMargin);
    deposit.keys.push({ pubkey: budget, isWritable: false, isSigner: false });
    await send("deposit", deposit, trader);
    const before = await vaultCash();
    await warm(MARK);
    await send("activate", await ix("activateMarket", [], { config, book, lpVault, feed, admin: signer(admin) }), admin);
    async function open(nonce, side) {
      await send("open-100x-" + side, await sdk.open(market, signer(trader), side, MARGIN, 100, {
        ...await current(), nonce, limitPrice: MARK, maxOpenFee: 120_000n,
      }, "pilot"), trader);
      const trade = await read("tradePosition", position(nonce));
      check(trade?.leverage === 100 && toInt(trade.reserve) === MARGIN * 4n &&
        toInt(trade.notional) === MARGIN * 100n, "100x receipt mismatch");
    }
    await open(0n, "long");
    await close(0n);
    await open(1n, "short");
    await open(2n, "long");
    for (let i = 1; i <= 40; i++) {
      await publish(MARK * BigInt(1000 + i) / 1000n);
      if (i === 8) await send("KO", await sdk.settle(market, signer(trader), 1n, signer(keeper), "pilot"), keeper);
    }
    await send("CAP", await sdk.settle(market, signer(trader), 2n, signer(keeper), "pilot"), keeper);
    const expectedKo = quote({ margin: MARGIN, leverage: 100n, entry: MARK, mark: MARK * 1008n / 1000n,
      side: "short", permissionless: true, terms: { cap: 4n, openBps: 6n, closeBps: 6n, koBps: 8500n, rewardCap: 10_000_000n } });
    check(toInt((await read("pilotBudget", budget)).spent) === 4n * MARGIN &&
      await vaultCash() + expectedKo.reward === before, "CAP/KO custody reconciliation failed");
  } else {
    await pauseBook();
    const positions = [];
    for (const nonce of [0n, 1n, 2n]) if (await read("tradePosition", position(nonce))) positions.push(nonce);
    if (positions.length) {
      const state = await read("priceFeed", feed);
      const mark = (toInt(state.latest.markHi) << 64n) + toInt(state.latest.markLo);
      check(mark > 0n, "No valid replay mark available for drain");
      await warm(mark);
      for (const nonce of positions) await close(nonce);
    }
  }
  await pauseBook();
  const user = await read("userMargin", traderMargin.userMargin);
  if (user && !user.free.isZero()) await send("withdraw-margin", await ix("withdrawMargin", [user.free], traderMargin), trader);
  const shares = (await read("lpPosition", lp.lpPosition)).shares;
  if (!shares.isZero()) await send("withdraw-sponsor", await ix("withdrawLp", [shares, bn(1)], lp), admin);
  const final = await read("marketBook", book);
  check(!final.active && ["reserved", "longOi", "shortOi", "totalLocked", "totalFree", "lpCapital", "totalShares"]
    .every(field => final[field].isZero()), "Pilot cleanup is not flat");
  return { market: market.toBase58(), spent: (await read("pilotBudget", budget)).spent.toString(),
    protocolFees: final.protocolFees.toString(), state: "paused-and-flat" };
}
