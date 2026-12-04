const rawPort = process.env.DARDO_MARKET_DATA_PORT;
const port = Number(rawPort);
export const workerRequired = Boolean(rawPort || process.env.DARDO_PRIVATE_RPC === "1");

export function workerRequest(path: string, params: URLSearchParams = new URLSearchParams(), signal?: AbortSignal) {
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error("market_data_unconfigured");
  const url = new URL(path, `http://127.0.0.1:${port}`);
  url.search = params.toString();
  return fetch(url, { cache: "no-store", redirect: "error", signal: signal ?? AbortSignal.timeout(1500) });
}

export async function exposureAvailable(mint?: string) {
  if (!workerRequired) return true;
  if (!process.env.DARDO_HELIUS_BUDGET_DB) return false;
  try {
    const reply = await workerRequest("/status", mint ? new URLSearchParams({ mint }) : undefined);
    return reply.ok && (await reply.json()).open === true;
  } catch { return false; }
}
