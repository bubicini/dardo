import { SYSVAR_CLOCK_PUBKEY, type AccountInfo, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { DARDO_PROGRAM_ID, marketAccounts, traderAccounts, type DardoAccounts, type dardoInstructions } from "./instructions.ts";
import { quote, U64_MAX } from "./quote.ts";

type Client = ReturnType<typeof dardoInstructions>;
export type Candidate = Readonly<{ market: PublicKey; owner: PublicKey; nonce: bigint }>;
type Snapshot = (keys: PublicKey[]) => Promise<(AccountInfo<Buffer> | null)[]>;
const SYSVAR_OWNER = new PublicKey("Sysvar1111111111111111111111111111111111111");
const unsigned = (n: { toString(radix: number): string }) => BigInt(`0x${n.toString(16)}`);

/** Process an explicit, bounded set of position identities from the caller's index. */
export async function runFixtureKeeper(options: {
  client: Client;
  actor: PublicKey;
  candidates: readonly Candidate[];
  snapshot: Snapshot;
  submit: (instruction: TransactionInstruction) => Promise<void>;
}) {
  const { client, actor, candidates, snapshot, submit } = options;
  if (candidates.length > 64) throw new RangeError("Keeper batch exceeds 64 candidates");
  const seen = new Set<string>();
  const results: ("submitted" | "missing" | "stale" | "no-knockout" | "invalid" | "read-failed" | "submit-failed")[] = [];
  for (const candidate of candidates) {
    const { market, owner, nonce } = candidate;
    const { feed } = marketAccounts(market);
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
      const source = coder.decode<DardoAccounts["fixtureFeed"]>("fixtureFeed", feedAccount.data);
      const margin = coder.decode<DardoAccounts["userMargin"]>("userMargin", marginAccount.data);
      if (!trade.market.equals(market) || !trade.userMargin.equals(userMargin) || unsigned(trade.nonce) !== nonce
          || !source.market.equals(market) || !margin.market.equals(market) || !margin.owner.equals(owner)) {
        results.push("invalid");
        continue;
      }
      const now = clock.data.readBigInt64LE(32);
      const received = BigInt(source.receivedAt.toString());
      if (source.sequence.isZero() || now < received || now - received > 15n) {
        results.push("stale");
        continue;
      }
      const result = quote({
        margin: unsigned(trade.margin), leverage: BigInt(trade.leverage), entry: unsigned(trade.entry),
        mark: unsigned(source.mark), side: "long" in trade.side ? "long" : "short", permissionless: true,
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
      await submit(await client.settle(market, owner, nonce, actor));
      results.push("submitted");
    } catch {
      // The mark may move or another keeper may settle before this transaction lands.
      results.push("submit-failed");
    }
  }
  return results;
}
