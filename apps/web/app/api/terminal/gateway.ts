import { MINT } from "../../r07/live/devnet.ts";
import { readTerminal } from "../../r07/live/state.ts";
import { encodeSignature } from "@adaptive-perps/sdk/instructions";
import { lighthouseAccounts, verifyLighthouseDeployment } from "../../r07/live/lighthouse.ts";
import { verifiedDevnetFee } from "../../r07/live/reviewed-wire.ts";
import { requireRpc, validateFeeMessage, validatePacket } from "./packet.ts";
import { type heliusTransport, RpcFailure } from "./upstream.ts";

type Dict = Record<string, unknown>;
const signature = (value: unknown): value is string => typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{80,88}$/.test(value);
export const validSlot = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function object(value: unknown, keys: string[]): Dict {
  requireRpc(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key)));
  return value as Dict;
}

function confirmed(value: unknown, ...extra: string[]) {
  const params = object(value, ["commitment", ...extra]);
  requireRpc(params.commitment === "confirmed");
  return params;
}

function atSlot(value: unknown) {
  requireRpc(value === undefined || validSlot(value));
}

export function createGateway(upstream: ReturnType<typeof heliusTransport>, allowOpen?: (mint: string) => Promise<boolean>) {
  // Keep the same wire from being submitted twice by this process, including after an ambiguous result.
  const submitted = new Map<string, { mint: string; expires: number }>();
  return async (raw: unknown, signal?: AbortSignal, mint = MINT) => {
    const body = object(raw, ["jsonrpc", "id", "method", "params"]);
    requireRpc(body.jsonrpc === "2.0" && (typeof body.id === "string" && /^[\w-]{1,64}$/.test(body.id) || validSlot(body.id)) &&
      typeof body.method === "string" && (body.params === undefined || Array.isArray(body.params)));
    const params = body.params ?? [];
    const [value, options] = params;
    const connection = upstream.connection(signal);

    const scope = mint.toBase58();
    const exposure = allowOpen && (() => allowOpen(scope));
    async function verifyRegistration() {
      if (!mint.equals(MINT)) await readTerminal(connection, null, undefined, mint);
    }

    switch (body.method) {
      case "getGenesisHash": requireRpc(params.length === 0); break;
      case "getSlot": case "getLatestBlockhash":
        requireRpc(params.length === 1);
        atSlot(confirmed(value, "minContextSlot").minContextSlot);
        break;
      case "getBlockHeight": {
        requireRpc(params.length === 1);
        const config = object(value, ["commitment"]);
        requireRpc(config.commitment === "confirmed" || config.commitment === "finalized");
        break;
      }
      case "getMinimumBalanceForRentExemption":
        requireRpc(params.length === 2 && (value === 80 || value === 96 || value === 137));
        confirmed(options);
        break;
      case "getMultipleAccounts": {
        requireRpc(params.length === 2 && Array.isArray(value) && value.length === lighthouseAccounts.length &&
          value.every((key, index) => key === lighthouseAccounts[index].toBase58()));
        const config = confirmed(options, "minContextSlot", "encoding");
        requireRpc(config.encoding === "base64" && validSlot(config.minContextSlot));
        break;
      }
      case "getSignatureStatuses": {
        requireRpc(params.length === 2 && Array.isArray(value) && value.length === 1 && signature(value[0]));
        requireRpc(object(options, ["searchTransactionHistory"]).searchTransactionHistory === true);
        break;
      }
      case "getTransaction": {
        requireRpc(params.length === 2 && signature(value));
        requireRpc(confirmed(options, "maxSupportedTransactionVersion").maxSupportedTransactionVersion === 0);
        const entry = submitted.get(value);
        if (!entry || entry.mint !== scope || entry.expires <= Date.now()) return { id: body.id, result: null };
        break;
      }
      case "getFeeForMessage":
        requireRpc(params.length === 2);
        confirmed(options);
        await validateFeeMessage(connection, value, mint);
        await verifyRegistration();
        break;
      case "simulateTransaction": {
        requireRpc(params.length === 2);
        const config = confirmed(options, "encoding", "sigVerify", "replaceRecentBlockhash");
        requireRpc(config.encoding === "base64" && typeof config.sigVerify === "boolean" && config.replaceRecentBlockhash === false);
        await validatePacket(connection, value, config.sigVerify, exposure, mint);
        await verifyRegistration();
        break;
      }
      case "sendTransaction": {
        requireRpc(params.length === 2);
        const config = object(options, ["encoding", "maxRetries", "preflightCommitment", "minContextSlot"]);
        requireRpc(config.encoding === "base64" && config.maxRetries === 2 && config.preflightCommitment === "confirmed" &&
          validSlot(config.minContextSlot));
        const packet = await validatePacket(connection, value, true, exposure, mint);
        await verifyRegistration();
        requireRpc(packet);
        const id = encodeSignature(packet.signature);
        for (const [key, entry] of submitted) if (entry.expires <= Date.now()) submitted.delete(key);
        if (submitted.has(id)) throw new RpcFailure(-32000, "submission_already_attempted");
        if (submitted.size >= 128) throw new RpcFailure(429, "submission_budget");

        // Recheck the exact fee and pinned executable for callers outside the browser flow.
        const [, guardSlot] = await Promise.all([
          verifiedDevnetFee(connection, packet.message),
          packet.firstGuard === undefined ? config.minContextSlot : verifyLighthouseDeployment(connection, config.minContextSlot),
        ]);
        if (guardSlot === null) throw new RpcFailure(-32000, "lighthouse_identity");
        if (packet.opens && exposure && !await exposure()) throw new RpcFailure(503, "opening_suspended");
        if (submitted.has(id)) throw new RpcFailure(-32000, "submission_already_attempted");
        if (submitted.size >= 128) throw new RpcFailure(429, "submission_budget");
        signal?.throwIfAborted();
        submitted.set(id, { mint: scope, expires: Date.now() + 240_000 });
        const reply = await upstream.call({
          method: body.method, params: [value, { ...config, minContextSlot: guardSlot }],
        }, signal);
        if (reply.result !== id) throw new RpcFailure(-32000, "submission_uncertain");
        return { id: body.id, result: reply.result };
      }
      default: throw new RpcFailure(-32601, "method_not_allowed");
    }
    const reply = await upstream.call({ method: body.method, params }, signal);
    const contextOptions = body.method === "getMultipleAccounts" ? options : value;
    if (body.method === "getSlot" || body.method === "getLatestBlockhash" || body.method === "getMultipleAccounts") {
      const floor = (contextOptions as Dict).minContextSlot;
      const slot = body.method === "getSlot" ? reply.result : (reply.result as { context?: { slot?: unknown } } | null)?.context?.slot;
      if (!validSlot(slot) || (validSlot(floor) && slot < floor)) throw new RpcFailure(-32016, "stale_context");
    }
    return { id: body.id, result: reply.result };
  };
}
