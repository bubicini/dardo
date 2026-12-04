import { timingSafeEqual } from "node:crypto";
import { clientReasons, clientStages } from "../../r07/live/diagnostic-events.ts";

const stages = new Set<string>(["snapshot", "oracle-observation", "ingress", "signed-simulation", "unsigned-simulation", "getGenesisHash",
  "getAccountInfo", "getProgramAccounts", "getMultipleAccounts", "getLatestBlockhash", "getBlockHeight", "getSlot",
  "getMinimumBalanceForRentExemption", "getFeeForMessage", "getSignatureStatuses", "getTransaction", "sendTransaction"]);
const reasons = new Set(["ok", "rate_limited", "local_budget", "unavailable", "timeout", "transport", "gateway", "stale_context",
  "invalid_response", "upstream_rpc", "upstream_http", "wrong_cluster", "payload_size", "invalid_parameters", "signature",
  "simulation_rejected", "snapshot_rejected", "upstream_preflight", "opening_suspended", "active", "stale", "warmup", "reduce_only", "halted", "unknown"]);

type Event = { source: "server" | "client-unverified"; stage: string; reason: string; elapsedMs: number; at: number };

export function diagnostics(now = Date.now, enabled = () => process.env.DARDO_RPC_METRICS === "1") {
  const recent: Event[] = [];
  let minute = -1, quota = 0, lastRead = -Infinity;
  const keepMs = 15 * 60_000;
  function record(event: Omit<Event, "at">) {
    recent.push({ ...event, at: now() });
    if (recent.length > 160) recent.shift();
  }
  return {
    record(stage: string, reason: string, elapsedMs: number) {
      if (!enabled() || !stages.has(stage) || !Number.isFinite(elapsedMs)) return;
      record({ source: "server", stage, reason: reasons.has(reason) ? reason : "unknown", elapsedMs: Math.max(0, Math.min(60_000, Math.round(elapsedMs))) });
    },
    allowPost() {
      const slot = Math.floor(now() / 60_000);
      if (slot !== minute) { minute = slot; quota = 0; }
      return enabled() && ++quota <= 24;
    },
    accept(input: unknown) {
      if (!enabled() || typeof input !== "object" || input === null || Object.keys(input).length !== 3 ||
          !("stage" in input && "reason" in input && "elapsedMs" in input)) return false;
      const { stage, reason, elapsedMs } = input;
      if (typeof stage !== "string" || !clientStages.some(item => item === stage) ||
          typeof reason !== "string" || !clientReasons.some(item => item === reason) ||
          typeof elapsedMs !== "number" || !Number.isInteger(elapsedMs) || elapsedMs < 0 || elapsedMs > 60_000) return false;
      record({ source: "client-unverified", stage, reason, elapsedMs });
      return true;
    },
    allowRead(token: string | undefined, authorization: string | null) {
      if (!enabled() || !token || !/^[A-Za-z0-9_-]{32,128}$/.test(token) || authorization?.length !== token.length + 7 ||
          !authorization.startsWith("Bearer ")) return false;
      const actual = Buffer.from(authorization.slice(7));
      const expected = Buffer.from(token);
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected) || now() - lastRead < 2000) return false;
      lastRead = now();
      return true;
    },
    read() {
      return recent.filter(event => now() - event.at < keepMs).map(event => ({ ...event }));
    },
  };
}

export const terminalDiagnostics = diagnostics();
