import { type NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { devnetConnection } from "../../r07/live/devnet";
import { terminalProtocol } from "../../r07/live/protocol";
import { encodeTerminal } from "../../r07/live/wire";

export const dynamic = "force-dynamic";
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
let activeReads = 0;

export async function GET(request: NextRequest) {
  // This endpoint exposes one pinned market and an optional owner's public accounts.
  const params = request.nextUrl.searchParams;
  const raw = params.get("owner");
  let owner: PublicKey | null = null;
  try {
    if ([...params.keys()].some(key => key !== "owner") || params.getAll("owner").length > 1 ||
        (raw !== null && (raw.length < 32 || raw.length > 44))) throw new Error();
    if (raw) owner = new PublicKey(raw);
  } catch {
    return Response.json({ error: "Invalid wallet address." }, { status: 400, headers });
  }

  if (activeReads >= 4) {
    return Response.json({ error: "Devnet reads are busy. Try again shortly." }, { status: 429, headers });
  }
  activeReads++;
  try {
    const token = process.env.HELIUS_FREE_API ?? process.env.HELIUS_API_KEY;
    if (token) {
      const url = new URL("https://devnet.helius-rpc.com/");
      url.searchParams.set("api-key", token);
      try {
        const state = await terminalProtocol.read(devnetConnection(url.href), owner);
        return new Response(encodeTerminal(state), { headers });
      } catch {
        // Public Devnet is an independent read fallback.
      }
    }
    const state = await terminalProtocol.read(devnetConnection(), owner);
    return new Response(encodeTerminal(state), { headers });
  } catch {
    return Response.json({ error: "Verified Devnet data is unavailable." }, { status: 503, headers });
  } finally {
    activeReads--;
  }
}
