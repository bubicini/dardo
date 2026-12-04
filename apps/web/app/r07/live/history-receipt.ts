import { ComputeBudgetProgram, PublicKey, type Connection, type VersionedTransactionResponse } from "@solana/web3.js";
import { DARDO_PROGRAM_ID, dardoInstructions, marketAccounts, traderAccounts, decodeReservedOpen, decodeWalletClose } from "@adaptive-perps/sdk/instructions";
import { marketIdentity } from "@adaptive-perps/sdk/market";
import { MINT } from "./devnet.ts";
import { lighthouseProgram } from "./lighthouse.ts";

export type TradeFact =
  | { kind: "open"; nonce: string; slot: number; side: "long" | "short"; margin: string; leverage: number; openFee: string }
  | { kind: "close"; nonce: string; slot: number; pnl: string; closeFee: string; minPayout: string };

// Read confirmed transaction metadata, not the review's estimated PnL.
// Only the canonical owner-signed legacy trade composition is supported.
export async function tradeFact(connection: Connection, receipt: VersionedTransactionResponse, owner: string, mint = MINT): Promise<TradeFact | undefined> {
  try {
    const { market } = marketIdentity(mint);
    const { meta, transaction, slot } = receipt;
    const message = transaction.message;
    const keys = message.staticAccountKeys;
    if (!meta || meta.err !== null || message.version !== "legacy" || keys[0]?.toBase58() !== owner ||
        meta.preBalances.length !== keys.length || meta.postBalances.length !== keys.length ||
        !Number.isSafeInteger(slot) || slot < 0) return;
    const sdk = dardoInstructions({ connection });
    const actor = new PublicKey(owner);
    const { lpVault, marginVault, feeVault } = marketAccounts(market, "live");
    const delta = (key: PublicKey) => {
      const i = keys.findIndex(k => k.equals(key));
      if (i < 0 || !Number.isSafeInteger(meta.preBalances[i]) || !Number.isSafeInteger(meta.postBalances[i])) throw new Error("Unknown vault balance");
      return BigInt(meta.postBalances[i]) - BigInt(meta.preBalances[i]);
    };
    const instructions = message.compiledInstructions;
    if (instructions.some(ix => ![DARDO_PROGRAM_ID, ComputeBudgetProgram.programId, lighthouseProgram]
      .some(program => keys[ix.programIdIndex]?.equals(program)))) return;
    const dardo = instructions.filter(ix => keys[ix.programIdIndex]?.equals(DARDO_PROGRAM_ID));
    // Anchor exposes InstructionCoder as an encode-only interface, while the
    // concrete Borsh instruction coder also implements decode. Narrow the
    // capability at runtime rather than importing another Anchor dependency.
    const coder = sdk.program.coder.instruction;
    if (!("decode" in coder) || typeof coder.decode !== "function") return;
    const decode = coder.decode.bind(coder) as (data: Buffer) => { name: string; data: unknown } | null;
    const decoded = dardo.map(ix => decodeReservedOpen(ix.data) ?? decodeWalletClose(ix.data) ?? decode(Buffer.from(ix.data)));
    if (!decoded.length || decoded.some(ix => !ix)) return;
    const last = decoded.at(-1)!;
    type Integer = { toString(): string };
    type Intent = { nonce: Integer; sequence: Integer; expiresAtSlot: Integer; limitPrice: Integer; maxOpenFee: Integer; minPayout: Integer };
    const data = last.data as unknown as { side?: Record<string, unknown>; nonce: Integer; margin: Integer; leverage: number; intent: Intent; profitReserve?: Integer };
    const intent = data.intent;
    const equal = (ix: typeof dardo[number], expected: Awaited<ReturnType<typeof sdk.open>>) =>
      Buffer.from(ix.data).equals(expected.data) && ix.accountKeyIndexes.length === expected.keys.length &&
      ix.accountKeyIndexes.every((index, i) => keys[index]?.equals(expected.keys[i].pubkey));
    const fee = delta(feeVault);
    if (fee < 0n) return;
    if (last.name === "openPosition" || last.name === "openReservedPosition") {
      const side = data.side && "long" in data.side ? "long" : data.side && "short" in data.side ? "short" : null;
      const nonce = BigInt(intent.nonce.toString()), margin = BigInt(data.margin.toString()), leverage = Number(data.leverage);
      if (!side || margin <= 0n || fee > BigInt(intent.maxOpenFee.toString()) || delta(lpVault) !== 0n) return;
      const reviewed={nonce,sequence:BigInt(intent.sequence.toString()),expiresAtSlot:BigInt(intent.expiresAtSlot.toString()),
        limitPrice:BigInt(intent.limitPrice.toString()),maxOpenFee:BigInt(intent.maxOpenFee.toString())};
      const expected=last.name==="openReservedPosition" ?
        await sdk.openReserved(market,actor,side,margin,leverage,reviewed,BigInt(data.profitReserve!.toString()),"live") :
        await sdk.open(market,actor,side,margin,leverage,reviewed,"live");
      if (!equal(dardo.at(-1)!, expected)) return;
      let deposit = 0n;
      const prefix = decoded.slice(0, -1);
      if (prefix.length > 2) return;
      for (let i = 0; i < prefix.length; i++) {
        const entry = prefix[i]!;
        if (entry.name === "initializeUserMargin" && i === 0 && prefix.length === 2 && nonce === 0n) {
          if (!equal(dardo[i], await sdk.initializeMargin(market, actor))) return;
        } else if (entry.name === "depositMargin" && i === prefix.length - 1) {
          deposit = BigInt((entry.data as unknown as { amount: Integer }).amount.toString());
          if (deposit <= 0n || deposit > margin + fee || !equal(dardo[i], await sdk.changeMargin(market, actor, "deposit", deposit))) return;
        } else return;
      }
      if (delta(marginVault) !== deposit - fee) return;
      return { kind: "open", nonce: String(nonce), slot, side, margin: String(margin), leverage, openFee: String(fee) };
    }
    if ((last.name === "closePosition" || last.name === "closePositionToWallet") && dardo.length === 1) {
      const toWallet = last.name === "closePositionToWallet";
      const nonce = BigInt(data.nonce.toString()), minPayout = BigInt(intent.minPayout.toString());
      const expected = await (toWallet ? sdk.closeToWallet : sdk.close)(market, actor, nonce, {
        sequence: BigInt(intent.sequence.toString()), expiresAtSlot: BigInt(intent.expiresAtSlot.toString()), minPayout,
      }, "live");
      if (!equal(dardo[0], expected)) return;
      const pnl = -delta(lpVault);
      if (toWallet) {
        const payout = pnl - fee - delta(marginVault);
        const returnedRent = -delta(traderAccounts(market, actor, nonce).position);
        if (payout < minPayout || returnedRent <= 0n || !Number.isSafeInteger(meta.fee) || meta.fee < 0 ||
            delta(actor) !== payout + returnedRent - BigInt(meta.fee)) return;
      } else if (delta(marginVault) !== pnl - fee) return;
      return { kind: "close", nonce: String(nonce), slot, pnl: String(pnl), closeFee: String(fee), minPayout: String(minPayout) };
    }
  } catch { /* Missing or unsupported evidence: never invent a PnL. */ }
}
