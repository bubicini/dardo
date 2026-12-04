import { DEFAULT_MINT, executionMints } from "@adaptive-perps/sdk/market";
import { type NextRequest } from "next/server";
import { isPrivateRequest, privateRpcConfig } from "../upstream";
import { validFact } from "../../../r07/live/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const config = privateRpcConfig(process.env);

// Only a bounded, owner-scoped seed prepared by the operator from finalized
// receipts. This is not a general transaction-history RPC endpoint.
export async function GET(request: NextRequest) {
  if (!config || !isPrivateRequest(request, config.codespace)) return new Response(null, { status: 403, headers });
  const params = request.nextUrl.searchParams;
  const owner = params.get("owner");
  const mint = params.get("mint") ?? DEFAULT_MINT;
  if (params.size !== (params.has("mint") ? 2 : 1) || params.getAll("owner").length !== 1 ||
      !executionMints(process.env.DARDO_EXECUTION_MINTS).includes(mint) || !owner || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) return new Response(null, { status: 400, headers });
  const raw = process.env.DARDO_HISTORY_SEED;
  if (!raw || raw.length > 24_000) return Response.json([], { headers });
  try {
    const seed = JSON.parse(raw);
    const scoped = mint === DEFAULT_MINT ? seed : Object.hasOwn(seed, mint) ? seed[mint] : {};
    const rows = scoped && Object.hasOwn(scoped, owner) ? scoped[owner] : [];
    return Response.json(Array.isArray(rows) && rows.length <= 20 ? rows.filter(row => row &&
      typeof row.signature === "string" && /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(row.signature) &&
      Number.isSafeInteger(row.confirmedAt) && row.confirmedAt > 0 && row.confirmedAt <= Date.now() &&
      (row.label === "Open position" || row.label === "Close position") && validFact(row.trade)) : [], { headers });
  } catch { return Response.json([], { headers }); }
}
