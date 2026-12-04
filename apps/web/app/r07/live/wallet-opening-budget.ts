// Wallet-first presentation budget. All amounts are lamports.
export type OpeningCosts = { marginRent: bigint; positionRent: bigint; maxFee: bigint };
export function walletOpeningBudget(wallet: bigint | null, free: bigint, hasMargin: boolean, costs: OpeningCosts | null) {
  if (wallet === null || costs === null || wallet < 0n || free < 0n ||
      costs.marginRent <= 0n || costs.positionRent <= 0n || costs.maxFee <= 0n) return null;
  const overhead = costs.positionRent + costs.maxFee + (hasMargin ? 0n : costs.marginRent);
  const walletSpendable = wallet >= overhead ? wallet - overhead : 0n;
  return { overhead, walletSpendable, available: wallet >= overhead ? walletSpendable + free : 0n, canPayOverhead: wallet >= overhead };
}
