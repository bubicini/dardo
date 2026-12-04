import { PublicKey, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { readFile } from "node:fs/promises";
import { DARDO_PROGRAM_ID, dardoInstructions, marketAccounts } from "../../packages/sdk/instructions.ts";
import { DEFAULT_MINT, marketIdentity } from "../../packages/sdk/market.ts";
import { AMM, TOKEN, TOKEN_2022 } from "./pumpswap.mjs";
import { discover, relayStep, asBig, RELAY_POLL_MS } from "./relay.mjs";
import { liveKeeper } from "./keeper.mjs";
import { devnetSender, helius, listen, pause, requireCluster, signer, sourceReader } from "./runtime.mjs";
import { configuredGovernor } from "../market-data/governor.mjs";
import { compatibility, mainnetRead } from "../market-data/source.mjs";

const log = (component, status, details = {}) =>
  console.log(JSON.stringify({ time: new Date().toISOString(), component, status, ...details }));
const halt = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => halt.abort());

async function checkSocket(rpc) {
  await new Promise((resolve, reject) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      reject(new Error("WSS subscription timeout"));
    }, 7000);
    listen(rpc.socket, { method: "slotSubscribe" }, () => {}, open => {
      if (open) {
        clearTimeout(timeout);
        controller.abort();
        resolve();
      }
    }, controller.signal);
  });
}

function relayErrorCategory(error) {
  const message = String(error?.message ?? "");
  if (/429|rate limit|too many requests/i.test(message)) return "rpc-rate-limit";
  if (/minimum context slot|minContextSlot/i.test(message)) return "rpc-context-slot";
  if (/timeout|timed out|aborted/i.test(message) || error?.name === "TimeoutError") return "rpc-timeout";
  if (/Confirmation pending/i.test(message)) return "confirmation-pending";
  if (/Transaction rejected|simulation failed/i.test(message)) return "transaction-rejected";
  if (/unbacked-|unsupported-pool|wrong-account|invalid-vault|missing-source-time|swaps-disabled/i.test(message)) return "source-validation";
  return "rpc-or-runtime";
}

async function cycle(name, tick, wss, interval = 5000) {
  let delay = interval;
  let lastSuccess = null;
  while (!halt.signal.aborted) {
    const start = Date.now();
    try {
      const data = await tick();
      lastSuccess = new Date().toISOString();
      log(name, "ok", { wss: wss(), lastSuccess, ...data });
      delay = interval;
    } catch (error) {
      delay = Math.min(delay * 2, 30_000);
      log(name, "degraded", { wss: wss(), lastSuccess, retrySeconds: delay / 1000, category: relayErrorCategory(error) });
    }
    await pause(Math.max(1000, delay - (Date.now() - start)));
  }
}

async function main() {
  const mode = process.argv[2];
  if (mode === "check") {
    for (const network of ["mainnet", "devnet"]) {
      const rpc = helius(network);
      await requireCluster(rpc);
      log(network, "https-ok");
      await checkSocket(rpc);
      log(network, "wss-ok");
    }
    return;
  }
  if (!["discover", "relay", "keeper"].includes(mode)) throw new Error("Unknown mode");
  if (mode !== "discover" && !configuredGovernor()) throw new Error("Shared Helius budget required");
  const base = new PublicKey(process.argv[3]);
  const { market, source: sourceKey } = marketIdentity(base);
  const mint = base.toBase58();
  const pilotMode = process.env.DARDO_DEVNET_100X_PILOT === "1";
  const standardOnly = mint !== DEFAULT_MINT || pilotMode;
  if (mode === "keeper") {
    const target = helius("devnet");
    const actor = await signer("keeper");
    const sender = await devnetSender(target, actor);
    const accounts = marketAccounts(market, "live");
    const registered = await target.connection.getAccountInfo(accounts.feed, "confirmed");
    if (!registered?.owner.equals(DARDO_PROGRAM_ID)) throw new Error("Missing registered Devnet market");
    const feed = dardoInstructions(target).program.coder.accounts.decode("priceFeed", registered.data);
    if (!feed.market.equals(market) || feed.publisher.equals(actor.publicKey)) throw new Error("Keeper authority conflict");
    const keeper = liveKeeper(dardoInstructions(target), target.connection, market, actor.publicKey, {
      ...sender, submit: async ix => {
        const receipt = await sender.submit(ix);
        log("keeper", "settled", { mint, ...receipt, explorer: `https://explorer.solana.com/tx/${receipt.signature}?cluster=devnet` });
      },
    });
    await cycle(mode, async () => ({ mint, ...await keeper.tick(Date.now()) }), () => false);
    return;
  }

  const source = helius("mainnet");
  await requireCluster(source);
  let guard;
  if (mode === "relay") {
    if (!process.env.DARDO_SOURCE_PINS) throw new Error("Approved source pins required");
    const pins = JSON.parse(await readFile(process.env.DARDO_SOURCE_PINS, "utf8"));
    const read = mainnetRead(process.env.HELIUS_API_KEY, configuredGovernor());
    await read("getGenesisHash", [], 0);
    guard = compatibility(read, pins);
    await guard.check();
  }
  const reader = sourceReader(source.connection);
  const baseProgram = standardOnly ? (await source.connection.getAccountInfo(base))?.owner : TOKEN;
  if (!baseProgram || ![TOKEN, TOKEN_2022].some(program => program.equals(baseProgram))) throw new Error("Unsupported mint owner");
  const { expected, createdAt, sample } = await discover(reader, base, process.argv[4], { standardOnly, baseProgram });
  log("discovery", sample.depth >= 10_000_000_000n && sample.timestamp - createdAt >= 3600n
    ? "initial-risk-screen-pass" : "below-initial-risk-floor", {
    mint, market: market.toBase58(), pool: expected.pool.toBase58(), createdAt: createdAt.toString(),
    baseDecimals: sample.decimals, mark: sample.mark.toString(), depth: sample.depth.toString(),
    slot: sample.sourceSlot.toString(), observedAt: sample.timestamp.toString(),
  });
  if (mode === "discover") return;

  const target = helius("devnet");
  const actor = await signer("oracle");
  const sender = await devnetSender(target, actor);
  const client = dardoInstructions(target);
  const feedKey = marketAccounts(market, "live").feed;
  async function owned(key) {
    const info = await target.connection.getAccountInfo(key, "confirmed");
    if (!info?.owner.equals(DARDO_PROGRAM_ID)) throw new Error("Missing registered Devnet market");
    return info.data;
  }
  async function readFeed() {
    const coder = client.program.coder.accounts;
    const feed = coder.decode("priceFeed", await owned(feedKey));
    if (!feed.market.equals(market) || !feed.publisher.equals(actor.publicKey)) throw new Error("Wrong price feed");
    return feed;
  }
  const feed = await readFeed();
  const registered = client.program.coder.accounts.decode("sourceConfig", await owned(feed.source));
  if (!feed.source.equals(sourceKey) || !registered.market.equals(market) || !registered.pool.equals(expected.pool)
      || !registered.sourceProgram.equals(AMM) || !registered.publisher.equals(actor.publicKey)
      || registered.version !== 1 || !("mainnet" in registered.network)
      || asBig(registered.createdAt) !== createdAt) throw new Error("Registration mismatch");

  let wss = false;
  const stop = listen(source.socket, {
    method: "accountSubscribe", params: [expected.quoteVault.toBase58(), { commitment: "confirmed", encoding: "base64" }],
  }, () => {}, state => { wss = state; }, halt.signal);
  try {
    await cycle(mode, async () => {
      await guard.check();
      let observation;
      // The confirmed HTTP snapshot must advance the on-chain source slot.
      // A newer WSS hint is not a required minimum for a different RPC node.
      const published = await relayStep({
        reader, expected, createdAt, readFeed, standardOnly,
        report: details => { observation = details; },
        readClock: async () => (await target.connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY)).data.readBigInt64LE(32),
        publish: async observation => {
          await guard.check();
          const receipt = await sender.submit(await client.updatePrice(market, actor.publicKey, observation));
          log("relay", "published", { mint, ...receipt, sequence: observation.sequence.toString(),
            explorer: `https://explorer.solana.com/tx/${receipt.signature}?cluster=devnet` });
        },
      });
      return { mint, published, ...observation };
    }, () => wss, RELAY_POLL_MS);
  } finally { stop(); }
}

main().catch(() => {
  // RPC errors can contain credentials in URL/query strings; never emit them.
  log("service", "failed", { hint: "Verify command arguments, RPC access, registered market and operational signer." });
  process.exitCode = 1;
});
