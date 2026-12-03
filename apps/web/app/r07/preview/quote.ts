// Reproduces the R07 sample calculator. It has no SDK or transaction path.
export type Side = "long" | "short";

const lamportsPerSol = 1_000_000_000n;
const priceUnit = 10n ** 18n;
const feeBps = 6n;

export function formatSol(amount: bigint) {
  const whole = amount / lamportsPerSol;
  const fraction = (amount % lamportsPerSol)
    .toString()
    .padStart(9, "0")
    .replace(/0+$/, "");
  return `${whole}${fraction ? `.${fraction}` : ""} SOL`;
}

function parseFixed(value: string, decimals: number) {
  const [whole, fraction = ""] = value.split(".");
  return (
    BigInt(whole) * 10n ** BigInt(decimals) +
    BigInt(fraction.padEnd(decimals, "0"))
  );
}

function formatPrice(price: bigint) {
  if (price <= 0n) return "Not reachable";
  return `${price / priceUnit}.${(price % priceUnit).toString().padStart(18, "0").slice(0, 8)}`;
}

export function maxPreviewMargin(available: bigint, leverage: number) {
  return formatSol(
    (available * 10000n) / (10000n + BigInt(leverage) * feeBps),
  ).replace(" SOL", "");
}

export function previewQuote(
  marginInput: string,
  available: bigint,
  price: string,
  leverage: number,
  side: Side,
) {
  const margin = /^\d+(\.\d{0,9})?$/.test(marginInput)
    ? parseFixed(marginInput, 9)
    : 0n;
  if (margin < 10000n || margin > available) {
    return {
      disabled: true,
      action: "Enter valid margin",
      notional: "—",
      liquidation: "—",
      capPrice: "—",
      loss: "—",
      profit: "—",
      fee: "—",
      totalFee: "—",
    };
  }

  const notional = margin * BigInt(leverage);
  const reserve = margin * 4n;
  const fee = (notional * feeBps + 9999n) / 10000n;
  const entry = parseFixed(price, 18);
  const direction = side === "long" ? 1n : -1n;
  const liquidationDistance =
    (((margin * 8500n) / 10000n - fee) * entry) / notional;
  const disabled = margin + fee > available;
  return {
    disabled,
    action: disabled ? "Insufficient margin" : `Review ${side}`,
    notional: formatSol(notional),
    liquidation: formatPrice(entry - direction * liquidationDistance),
    capPrice: formatPrice(entry + (direction * reserve * entry) / notional),
    loss: formatSol(margin + fee),
    profit: formatSol(reserve),
    fee: `${formatSol(fee).replace(" SOL", "")} / ${formatSol(fee)}`,
    totalFee: formatSol(fee * 2n),
  };
}

export type PreviewQuote = ReturnType<typeof previewQuote>;
