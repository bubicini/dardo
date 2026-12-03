import type { Side } from "./quote";

const plotX = (move: number) => 65 + ((move + 100) * 429) / 200;
const plotY = (profit: number) => 172 - 36 * profit;

// The separate protocol explainer uses the fixed 1 SOL × 5 educational example.
export function examplePayoff(side: Side, move: number) {
  const direction = side === "long" ? 1 : -1;
  const plotProfit = (value: number) =>
    Math.max(-1, Math.min(4, value * 0.05 * direction));
  const path = [-100, -80, -20, 0, 20, 80, 100]
    .map(
      (value, index) =>
        `${index ? "L" : "M"}${plotX(value)} ${plotY(plotProfit(value))}`,
    )
    .join(" ");
  const profit = plotProfit(move);
  const gross = 1 + profit;
  const fee = Math.min(0.003, gross);
  return {
    path,
    area: path + " L494 172 L65 172 Z",
    x: plotX(move),
    y: plotY(profit),
    pnl: Number(profit.toFixed(3)),
    payout: Number((gross - fee).toFixed(3)),
    reason:
      Math.max(0, -profit) + fee >= 0.85
        ? "KO"
        : profit === 4
          ? "CAP"
          : "Voluntary",
  };
}
