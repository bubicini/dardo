import type { MouseEvent } from "react";

export type View = "landing" | "trade" | "markets" | "vaults" | "risk";
export type Navigate = (view: View) => void;

export function viewFromHash(hash: string): View {
  switch (hash) {
    case "#trade":
      return "trade";
    case "#markets":
      return "markets";
    case "#pool":
    case "#vaults":
      return "vaults";
    case "#risk":
    case "#payoff":
    case "#reserve":
    case "#leverage":
    case "#indexer":
    case "#gateway":
    case "#protect":
    case "#adaptive":
    case "#execution":
    case "#discover":
    case "#oracle":
    case "#settlement":
    case "#disclosures":
      return "risk";
    default:
      return "landing";
  }
}

export function jump(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById(event.currentTarget.hash.slice(1))?.scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
}
