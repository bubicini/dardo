import { SYSVAR_CLOCK_PUBKEY, type AccountInfo, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { DARDO_PROGRAM_ID, marketAccounts, traderAccounts, type DardoAccounts, type dardoInstructions } from "./instructions.ts";
import { quote, U64_MAX } from "./quote.ts";

type Client = ReturnType<typeof dardoInstructions>;
export type Candidate = Readonly<{ market: PublicKey; owner: PublicKey; nonce: bigint }>;
type Snapshot = (keys: PublicKey[]) => Promise<(AccountInfo<Buffer> | null)[]>;
const SYSVAR_OWNER = new PublicKey("Sysvar1111111111111111111111111111111111111");
const unsigned = (n: { toString(radix: number): string }) => BigInt(`0x${n.toString(16)}`);

/** Process an explicit, bounded set of position identities from the caller's index. */
type KeeperOptions = {
  client: Client;
  actor: PublicKey;
  candidates: readonly Candidate[];
  snapshot: Snapshot;
  submit: (instruction: TransactionInstruction) => Promise<void>;
};

export function runFixtureKeeper(options: KeeperOptions) {
  return runKeeper({ ...options, mode: "fixture" });
}

export async function runKeeper(options: KeeperOptions & (
  { mode: "fixture" } | { mode: "live" | "pilot"; preflight: (instruction: TransactionInstruction) => Promise<boolean> }
)) {
  const { client, actor, candidates, snapshot, submit, mode } = options;
  if (candidates.length > 64) throw new RangeError("Keeper batch exceeds 64 candidates");
  const seen = new Set<string>();
  const results: ("submitted" | "missing" | "stale" | "no-knockout" | "invalid" | "read-failed" | "preflight-rejected" | "submit-failed")[] = [];
  for (const candidate of candidates) {
    const { market, owner, nonce } = candidate;
    const { feed } = marketAccounts(market, mode);
    if (nonce < 0n || nonce > U64_MAX) {
      results.push("invalid");
      continue;
    }
    const { position, userMargin } = traderAccounts(market, owner, nonce);
    const key = position.toBase58();
    if (seen.has(key)) continue;
    seen.add(key);
    let accounts;
    try {
      accounts = await snapshot([position, feed, userMargin, SYSVAR_CLOCK_PUBKEY]);
    } catch {
      results.push("read-failed");
      continue;
    }
    const [positionAccount, feedAccount, marginAccount, clock] = accounts;
    if (!positionAccount) {
      results.push("missing");
      continue;
    }
    if (![positionAccount, feedAccount, marginAccount].every(account => account?.owner.equals(DARDO_PROGRAM_ID))
        || !feedAccount || !marginAccount || !clock?.owner.equals(SYSVAR_OWNER) || clock.data.length < 40) {
      results.push("invalid");
      continue;
    }
    try {
      const coder = client.program.coder.accounts;
      const trade = coder.decode<DardoAccounts["tradePosition"]>("tradePosition", positionAccount.data);
      const source = mode !== "fixture"
        ? (() => {
            const feed = coder.decode<DardoAccounts["priceFeed"]>("priceFeed", feedAccount.data);
            return { market: feed.market, receivedAt: feed.receivedAt, observedAt: feed.latest.timestamp,
              sequence: feed.latest.sequence, mark: unsigned(feed.latest.markLo) | (unsigned(feed.latest.markHi) << 64n),
              usable: feed.padding === (mode === "pilot" ? 1 : 0)
                && feed.sourceValid === 1 && (feed.status === 1 || feed.status === 2) };
          })()
        : (() => {
            const feed = coder.decode<DardoAccounts["fixtureFeed"]>("fixtureFeed", feedAccount.data);
            return { ...feed, observedAt: feed.receivedAt, mark: unsigned(feed.mark), usable: true };
          })();
      const margin = coder.decode<DardoAccounts["userMargin"]>("userMargin", marginAccount.data);
      if (!trade.market.equals(market) || !trade.userMargin.equals(userMargin) || unsigned(trade.nonce) !== nonce
          || !source.market.equals(market) || !margin.market.equals(market) || !margin.owner.equals(owner)) {
        results.push("invalid");
        continue;
      }
      const now = clock.data.readBigInt64LE(32);
      const received = BigInt(source.receivedAt.toString());
      const observed = BigInt(source.observedAt.toString());
      if (!source.usable || source.sequence.isZero() || now < received || now - received > 15n
          || now < observed || now - observed > 15n) {
        results.push("stale");
        continue;
      }
      const result = quote({
        margin: unsigned(trade.margin), leverage: BigInt(trade.leverage), entry: unsigned(trade.entry),
        mark: source.mark, side: "long" in trade.side ? "long" : "short", permissionless: true,
        terms: {
          cap: BigInt(trade.terms.cap), openBps: BigInt(trade.terms.openBps), closeBps: BigInt(trade.terms.closeBps),
          koBps: BigInt(trade.terms.koBps), rewardCap: unsigned(trade.terms.rewardCap),
        },
      });
      if (result.notional !== unsigned(trade.notional) || result.reserve !== unsigned(trade.reserve)) {
        results.push("invalid");
        continue;
      }
      if (result.reason === "VOLUNTARY") {
        results.push("no-knockout");
        continue;
      }
    } catch {
      results.push("invalid");
      continue;
    }
    try {
      const instruction = await client.settle(market, owner, nonce, actor, mode);
      if (options.mode !== "fixture" && !await options.preflight(instruction)) {
        results.push("preflight-rejected");
        continue;
      }
      await submit(instruction);
      results.push("submitted");
    } catch {
      // The mark may move or another keeper may settle before this transaction lands.
      results.push("submit-failed");
    }
  }
  return results;
}
