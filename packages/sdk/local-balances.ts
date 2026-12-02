import { Program, type IdlAccounts } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import idl from "../idl/adaptive_perps.json";
import type { AdaptivePerps } from "../idl/adaptive_perps";

type Accounts = IdlAccounts<AdaptivePerps>;
const connection = new Connection("http://127.0.0.1:3899", "confirmed");
// The generated Anchor type describes the camel-cased IDL used by Program.
const program = new Program<AdaptivePerps>(idl as unknown as AdaptivePerps, { connection });
const { programId, coder } = program;

export async function readLocalBalances(marketAddress: string, ownerAddress: string) {
  const market = new PublicKey(marketAddress);
  const owner = new PublicKey(ownerAddress);
  const [book] = PublicKey.findProgramAddressSync(
    [Buffer.from("market-book"), market.toBuffer()], programId,
  );
  const [margin] = PublicKey.findProgramAddressSync(
    [Buffer.from("user-margin"), market.toBuffer(), owner.toBuffer()], programId,
  );

  const { context, value: [bookAccount, marginAccount] } =
    await connection.getMultipleAccountsInfoAndContext([book, margin], "confirmed");
  if (!bookAccount?.owner.equals(programId) || !marginAccount?.owner.equals(programId)) {
    throw new Error("Market or margin account is unavailable");
  }
  const state = coder.accounts.decode<Accounts["marketBook"]>("marketBook", bookAccount.data);
  const user = coder.accounts.decode<Accounts["userMargin"]>("userMargin", marginAccount.data);
  if (!state.market.equals(market) || !user.market.equals(market) || !user.owner.equals(owner)) {
    throw new Error("Account identity does not match");
  }
  const capital = BigInt(`0x${state.lpCapital.toString(16)}`);
  const reserved = BigInt(`0x${state.reserved.toString(16)}`);
  return {
    slot: context.slot,
    capital,
    reserved,
    available: capital - reserved,
    marginFree: BigInt(`0x${user.free.toString(16)}`),
    marginLocked: BigInt(`0x${user.locked.toString(16)}`),
    fees: BigInt(`0x${state.protocolFees.toString(16)}`),
    lpLocked: !state.longOi.isZero() || !state.shortOi.isZero() || !state.reserved.isZero(),
  };
}
