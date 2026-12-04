import { DEVNET_GENESIS, DEVNET_RPC, MARKET } from "../apps/web/app/r07/live/devnet.ts";
import { marketAccounts } from "../packages/sdk/instructions.ts";

const token = process.env.HELIUS_API_KEY;
if (!token?.trim()) {
  console.error("BLOCKED: HELIUS_API_KEY is not configured for the read-only benchmark.");
  process.exit(1);
}

const helius = new URL("https://devnet.helius-rpc.com/");
helius.searchParams.set("api-key", token.trim());
const providers = [["Helius Developer", helius], ["Solana public Devnet", DEVNET_RPC]];
const accounts = marketAccounts(MARKET, "live");
const methods = [
  ["getLatestBlockhash", [{ commitment: "confirmed" }]],
  ["getMultipleAccounts", [[MARKET, accounts.book, accounts.feed, accounts.lpVault].map(key => key.toBase58()),
    { commitment: "confirmed", encoding: "base64" }]],
  ["getMinimumBalanceForRentExemption", [80, { commitment: "confirmed" }]],
];
const samples = 20;
const interval = 300;

async function invoke(endpoint, method, params, id) {
  const started = performance.now();
  try {
    const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }), redirect: "error",
      cache: "no-store", signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return { error: `http_${response.status}` };
    }
    const reply = await response.json();
    if (reply?.jsonrpc !== "2.0" || reply.id !== id || reply.error || reply.result == null) return { error: "rpc_error" };
    return { result: reply.result, ms: Math.round(performance.now() - started) };
  } catch (error) {
    return { error: error?.name === "TimeoutError" ? "timeout" : "transport" };
  }
}

const validated = await Promise.all(providers.map(async ([name, endpoint], index) => {
  const check = await invoke(endpoint, "getGenesisHash", [], index);
  if (check.result === DEVNET_GENESIS) return true;
  console.log(JSON.stringify({ provider: name, status: "blocked", reason: check.error ?? "wrong_cluster" }));
  return false;
}));
if (!validated.every(Boolean)) process.exit(1);

const records = providers.map(() => methods.map(() => ({ durations: [], errors: {} })));
for (let sample = 0; sample < samples; sample++) {
  for (const [m, [method, params]] of methods.entries()) {
    const order = sample % 2 ? [1, 0] : [0, 1];
    for (const p of order) {
      const reply = await invoke(providers[p][1], method, params, sample * methods.length + m);
      const row = records[p][m];
      if (reply.error) row.errors[reply.error] = (row.errors[reply.error] ?? 0) + 1;
      else row.durations.push(reply.ms);
    }
    await new Promise(resolve => setTimeout(resolve, interval));
  }
}
for (const [p, [provider]] of providers.entries()) {
  for (const [m, [method]] of methods.entries()) {
    const { durations, errors } = records[p][m];
    durations.sort((a, b) => a - b);
    const quantile = q => durations.length >= 20 ? durations[Math.ceil(durations.length * q) - 1] : null;
    console.log(JSON.stringify({ provider, method, calls: samples, successes: durations.length, errors,
      p50Ms: quantile(0.5), p95Ms: quantile(0.95) }));
  }
}
