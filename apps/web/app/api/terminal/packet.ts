import { Connection, Message, PACKET_DATA_SIZE, Transaction, type PublicKey } from "@solana/web3.js";
import { DARDO_PROGRAM_ID, dardoInstructions, decodeReservedOpen, decodeWalletClose, decodeProfitPolicy, profitPolicyAddress } from "@adaptive-perps/sdk/instructions";
import { marketIdentity } from "@adaptive-perps/sdk/market";
import { MINT } from "../../r07/live/devnet.ts";
import { MIN_MARGIN } from "../../r07/live/admission.ts";
import { lighthouseProgram } from "../../r07/live/lighthouse.ts";
import { decodeLegacyPacket, validateReviewedMessage, verifyWalletWire, withReviewedBudget } from "../../r07/live/reviewed-wire.ts";
import { RpcFailure } from "./upstream.ts";

export function requireRpc(condition: unknown): asserts condition {
  if (!condition) throw new RpcFailure(-32602, "invalid_parameters");
}

export function fromBase64(value: unknown) {
  requireRpc(typeof value === "string" && value.length <= 4 * Math.ceil(PACKET_DATA_SIZE / 3));
  const bytes = Buffer.from(value, "base64");
  requireRpc(bytes.length > 0 && bytes.length <= PACKET_DATA_SIZE && bytes.toString("base64") === value);
  return bytes;
}

async function reviewedMessage(connection: Connection, message: Message, mint: PublicKey) {
  const { market } = marketIdentity(mint);
  const owner = message.accountKeys[0];
  requireRpc(owner && message.header.numRequiredSignatures === 1);
  const sdk = dardoInstructions({ connection });
  const coder = sdk.program.coder.instruction;
  const decode = "decode" in coder ? coder.decode : null;
  requireRpc(typeof decode === "function");
  const instructions = message.compiledInstructions.slice(2);
  const firstGuard = instructions.findIndex(ix => message.accountKeys[ix.programIdIndex]?.equals(lighthouseProgram));
  const trade = firstGuard === -1 ? instructions : instructions.slice(0, firstGuard);
  requireRpc(trade.length >= 1 && trade.length <= 3);
  const decoded = trade.map(ix => {
    requireRpc(message.accountKeys[ix.programIdIndex]?.equals(DARDO_PROGRAM_ID));
    const item = (decodeReservedOpen(ix.data) ?? decodeWalletClose(ix.data) ?? decode.call(coder, Buffer.from(ix.data))) as { name: string; data: Record<string, unknown> } | null;
    requireRpc(item);
    return item;
  });
  const isOpen = (name:string) => name==="openPosition" || name==="openReservedPosition";
  const names = decoded.map(item => item.name==="openReservedPosition"?"openPosition":item.name).join(",");
  const newMargin = names === "initializeUserMargin,depositMargin,openPosition";
  const fundedOpen = names === "depositMargin,openPosition" || newMargin;
  requireRpc(decoded.length === 1 ? decoded[0].name !== "initializeLpPosition" :
    names === "initializeLpPosition,depositLp" || fundedOpen);

  const int = (value: unknown) => BigInt(String(value));
  if (fundedOpen) {
    const deposited = int(decoded.at(-2)!.data.amount);
    const { data } = decoded.at(-1)!;
    const intent = data.intent as Record<string, unknown>;
    requireRpc(intent);
    const required = int(data.margin) + int(intent.maxOpenFee);
    requireRpc(deposited > 0n && deposited <= required);
    if (newMargin) requireRpc(deposited === required && int(intent.nonce) === 0n);
  }

  const unsigned = new Transaction({ feePayer: owner, recentBlockhash: message.recentBlockhash });
  for (const { name, data } of decoded) {
    switch (name) {
      case "initializeUserMargin": unsigned.add(await sdk.initializeMargin(market, owner)); break;
      case "depositMargin": case "withdrawMargin":
        unsigned.add(await sdk.changeMargin(market, owner, name === "depositMargin" ? "deposit" : "withdraw", int(data.amount))); break;
      case "initializeLpPosition": unsigned.add(await sdk.initializeLp(market, owner)); break;
      case "depositLp": unsigned.add(await sdk.changeLp(market, owner, "deposit", int(data.amount), int(data.minShares))); break;
      case "withdrawLp": unsigned.add(await sdk.changeLp(market, owner, "withdraw", int(data.shares), int(data.minAssets))); break;
      case "revokeSession": unsigned.add(await sdk.revokeSession(market, owner, int(data.expectedGeneration))); break;
      case "openPosition": case "openReservedPosition": {
        const { side, leverage } = data;
        const intent = data.intent as Record<string, unknown>;
        requireRpc(side && typeof side === "object" && typeof leverage === "number" && intent && int(data.margin)>=MIN_MARGIN);
        requireRpc(leverage<=10 || (mint.equals(MINT) && name==="openReservedPosition" &&
          process.env.DARDO_DEVNET_100X_PILOT==="1" && process.env.DARDO_EXPLICIT_PROFIT_REVIEW==="1"));
        const direction = "long" in side ? "long" : "short";
        const reviewed = {nonce:int(intent.nonce),sequence:int(intent.sequence),expiresAtSlot:int(intent.expiresAtSlot),
          limitPrice:int(intent.limitPrice),maxOpenFee:int(intent.maxOpenFee)};
        if (name==="openReservedPosition") {
          requireRpc(process.env.DARDO_EXPLICIT_PROFIT_REVIEW==="1");
          const policy=decodeProfitPolicy(market,await connection.getAccountInfo(profitPolicyAddress(market),"confirmed"));
          const reserve=int(data.profitReserve);
          requireRpc(policy && reserve>0n && reserve<=policy.maxPositionReserve &&
            leverage<=policy.maxLeverage && int(data.margin)*BigInt(leverage)<=policy.maxPositionNotional);
          unsigned.add(await sdk.openReserved(market,owner,direction,int(data.margin),leverage,reviewed,reserve,"live"));
        } else unsigned.add(await sdk.open(market,owner,direction,int(data.margin),leverage,reviewed,"live"));
        break;
      }
      case "closePosition": case "closePositionToWallet": {
        const toWallet = name === "closePositionToWallet";
        if (toWallet) requireRpc(process.env.DARDO_PRIVATE_RPC === "1" && process.env.DARDO_WALLET_CLOSE_CANDIDATE === "1");
        const intent = data.intent as Record<string, unknown>;
        requireRpc(intent);
        unsigned.add(await (toWallet ? sdk.closeToWallet : sdk.close)(market, owner, int(data.nonce), {
          sequence: int(intent.sequence), expiresAtSlot: int(intent.expiresAtSlot), minPayout: int(intent.minPayout),
        }, "live")); break;
      }
      default: throw new RpcFailure(-32602, "invalid_parameters");
    }
  }
  return { approved: withReviewedBudget(unsigned).compileMessage(), opens: decoded.some(item => isOpen(item.name)) };
}

export async function validatePacket(connection: Connection, value: unknown, signed: boolean, allowOpen?: () => Promise<boolean>, mint = MINT) {
  const wire = fromBase64(value);
  const { transaction, message } = decodeLegacyPacket(wire);
  const { approved, opens } = await reviewedMessage(connection, message, mint);
  const packet = signed ? verifyWalletWire(approved, wire, approved.accountKeys[0], true) : null;
  if (!signed) requireRpc(transaction.signatures.every(sig => !sig.some(Boolean)) && Buffer.from(approved.serialize()).equals(message.serialize()));
  if (opens && allowOpen && !await allowOpen()) throw new RpcFailure(503, "opening_suspended");
  return packet && { ...packet, opens };
}

export async function validateFeeMessage(connection: Connection, value: unknown, mint = MINT) {
  const wire = fromBase64(value);
  const message = Message.from(wire);
  requireRpc(wire.equals(message.serialize()));
  validateReviewedMessage((await reviewedMessage(connection, message, mint)).approved, message, true);
}
