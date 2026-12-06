import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Connection, Keypair, Transaction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { configuredGovernor } from "../market-data/governor.mjs";

const networks = {
  mainnet: ["mainnet.helius-rpc.com", "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"],
  devnet: ["devnet.helius-rpc.com", "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"],
};
const authorities = {
  oracle: "d3at7TwCocq3EnkvERgoSpxwZUiQUwuXSnNaZx6HWKh",
  keeper: "C5WZ4RBfiAxQPBfFZmv7yXPPAV19FqXUjHErVwg4PSXZ",
};
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export function helius(network, token = process.env.HELIUS_API_KEY) {
  if (!token || !networks[network]) throw new Error("Missing Helius configuration");
  const [host, genesis] = networks[network];
  const endpoints = ["https", "wss"].map(scheme => {
    const url = new URL(`${scheme}://${host}/`);
    url.searchParams.set("api-key", token);
    return url.href;
  });
  const connection = new Connection(endpoints[0], {
    commitment: "confirmed", wsEndpoint: endpoints[1], disableRetryOnRateLimit: true,
    fetch: async (url, options) => {
      const body = JSON.parse(String(options?.body));
      if (Array.isArray(body) || (network === "mainnet" && !/^get[A-Z]/.test(body?.method ?? ""))) throw new Error("Unsupported RPC request");
      const governor = configuredGovernor();
      let denied = governor?.take(body.method, body.params, 0);
      // Only wait for a local governor rejection before a read/simulation
      // has been sent. Never retry a network response or a transaction send.
      if (network==="devnet" && process.env.DARDO_V4_RPC_PACING==="1" && (/^get[A-Z]/.test(body.method)||body.method==="simulateTransaction")) {
        for(let i=0;denied==="rate_budget"&&i<4;i++){
          await pause(275);
          denied=governor?.take(body.method,body.params,0);
        }
      }
      if (denied) throw new Error(denied);
      return fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(5000) });
    },
  });
  return { connection, socket: endpoints[1], genesis };
}

export async function requireCluster(rpc) {
  if (await rpc.connection.getGenesisHash() !== rpc.genesis) throw new Error("Unexpected genesis hash");
}

export function sourceReader(connection) {
  return {
    snapshot: (keys, minContextSlot) =>
      connection.getMultipleAccountsInfoAndContext(keys, { commitment: "confirmed", minContextSlot }),
    blockTime: slot => connection.getBlockTime(slot),
    signatures: (key, params) => connection.getSignaturesForAddress(key, params, "confirmed"),
    transaction: signature => connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }),
  };
}

export async function signer(role) {
  const expected = authorities[role];
  if (!expected) throw new Error("Unknown operational signer");
  const bytes = await readFile(join(homedir(), ".dardo-custody", `dardo-${role}-keypair.json`), "utf8");
  const key = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(bytes)));
  if (key.publicKey.toBase58() !== expected) throw new Error("Unexpected operational signer");
  return key;
}

export async function devnetSender(rpc, key) {
  if (rpc.genesis !== networks.devnet[1]) throw new Error("Devnet required");
  await requireCluster(rpc);
  const c = rpc.connection;
  return {
    async simulate(ix) {
      const { blockhash } = await c.getLatestBlockhash();
      const msg = new TransactionMessage({ payerKey: key.publicKey, recentBlockhash: blockhash, instructions: [ix] });
      const tx = new VersionedTransaction(msg.compileToV0Message());
      tx.sign([key]);
      return !(await c.simulateTransaction(tx, { sigVerify: true, commitment: "confirmed" })).value.err;
    },
    async submit(ix) {
      const block = await c.getLatestBlockhash();
      const tx = new Transaction({ ...block, feePayer: key.publicKey }).add(ix);
      tx.sign(key);
      const signature = await c.sendRawTransaction(tx.serialize(), { maxRetries: 2, preflightCommitment: "confirmed" });
      for (let i = 0; i < 8; i++) {
        const status = (await c.getSignatureStatuses([signature])).value[0];
        if (status?.err) throw new Error("Transaction rejected");
        if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return { signature, slot: status.slot };
        await pause(500);
      }
      throw new Error("Confirmation pending; reconcile before retry");
    },
  };
}

export function listen(endpoint, request, update, onState, abort) {
  let stopped = false;
  let delay = 1000;
  let timer;
  let heartbeat;
  let ws;
  const governor = configuredGovernor();
  const leaseId = crypto.randomUUID();
  function connect() {
    if (stopped) return;
    if (governor && !governor.streamLease(leaseId, 1, 4, 0)) { timer = setTimeout(connect, 15_000); return; }
    try { ws = new WebSocket(endpoint); }
    catch { timer = setTimeout(connect, delay); delay = Math.min(delay * 2, 30_000); return; }
    let last = Date.now();
    ws.addEventListener("open", () => ws.send(JSON.stringify({ jsonrpc: "2.0", id: 1, ...request })));
    ws.addEventListener("message", ({ data }) => {
      last = Date.now();
      try {
        if (governor && !governor.streamBytes(typeof data === "string" ? Buffer.byteLength(data) : data.size ?? 0, 0)) {
          ws.close();
          return;
        }
        const msg = JSON.parse(data);
        if (msg.id === 1 && !Number.isSafeInteger(msg.result)) { ws.close(); return; }
        if (msg.id === 1) { delay = 1000; onState(true); }
        if (msg.method) update(msg.params.result);
      } catch { ws.close(); }
    });
    ws.addEventListener("error", () => ws.close());
    ws.addEventListener("close", () => {
      clearInterval(heartbeat);
      governor?.releaseStream(leaseId);
      onState(false);
      if (!stopped) { timer = setTimeout(connect, delay); delay = Math.min(delay * 2, 30_000); }
    });
    heartbeat = setInterval(() => {
      if (Date.now() - last > 30_000 || (governor && !governor.streamLease(leaseId, 1, 4, 0))) ws.close();
      else if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getSlot" }));
    }, 10_000);
  }
  function stop() { stopped = true; clearTimeout(timer); clearInterval(heartbeat); ws?.close(); }
  abort?.addEventListener("abort", stop, { once: true });
  if (!abort?.aborted) connect();
  return stop;
}
