export const clientStages = ["owner-read", "prepare", "unsigned-simulation", "wallet", "signed-simulation",
  "signed-height", "signed-owner", "signed-fee", "signed-rent", "signed-terms", "lighthouse", "final-slot", "broadcast",
  "reconciliation"] as const;
export type ClientStage = (typeof clientStages)[number];

export const clientReasons = ["verification", "wallet-rejected", "transport", "rate-limited", "rpc-unavailable", "timeout", "unknown"] as const;
export type ClientReason = (typeof clientReasons)[number];

export function reportFailure(stage: ClientStage, reason: ClientReason, elapsedMs: number) {
  if (new URLSearchParams(window.location.search).get("rpc-metrics") !== "1") return;
  // A best-effort error signal only. The server treats this input as untrusted.
  void fetch("/api/terminal?diagnostics=1", {
    method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", redirect: "error",
    body: JSON.stringify({ stage, reason, elapsedMs: Math.min(60_000, Math.round(elapsedMs)) }),
    signal: AbortSignal.timeout(3000),
  }).catch(() => {});
}
