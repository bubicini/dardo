const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

async function check() {
  if (process.env.SOLANA_CLUSTER !== "devnet") {
    throw new Error("Set SOLANA_CLUSTER=devnet to run this read-only probe");
  }
  const key = process.env.HELIUS_API_KEY;
  const explicitEndpoint = process.env.DEVNET_RPC_URL;
  const endpoint = new URL(explicitEndpoint || "https://api.devnet.solana.com");
  const useHelius = !explicitEndpoint && Boolean(key);
  if (useHelius) {
    endpoint.hostname = "devnet.helius-rpc.com";
    endpoint.searchParams.set("api-key", key);
  }
  if (endpoint.protocol !== "https:") {
    throw new Error("Devnet RPC must use HTTPS");
  }
  let result;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash" }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return fail(`Devnet RPC returned HTTP ${response.status}`);
    ({ result } = await response.json());
  } catch {
    throw new Error("Could not read the Devnet RPC");
  }
  if (result !== DEVNET_GENESIS) throw new Error("Devnet genesis hash mismatch");
  console.log(useHelius ? "Helius Devnet RPC verified" : "Devnet RPC verified");
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

check().catch((error) => fail(error instanceof TypeError ? "Invalid Devnet RPC URL" : error.message));
