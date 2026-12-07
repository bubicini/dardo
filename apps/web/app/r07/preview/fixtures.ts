// R07 sample markets and balances. Used only by the offline design preview.
export type PreviewMarket = {
  symbol: string;
  name: string;
  price: string;
  change: string;
  max: number;
  color: string;
  watch: boolean;
  icon?: string;
  metadataUri?:string|null;
  imageUrl?:string;
  mint?: string;
  watchOnly?: boolean;
  volume24h?: string;
  liquidity?: string;
  unitPrice?: string;
  poolAge?: string;
  marketCapSource?: string;
  marketCapUsd?: number|null;
  liquidityUsd?: number;
};

export const previewMarkets: readonly PreviewMarket[] = [
  {
    symbol: "BONK",
    name: "Bonk",
    price: "0.00012480",
    change: "+4.82%",
    max: 10,
    color: "orange",
    watch: true,
    icon: "bonk",
  },
  {
    symbol: "WIF",
    name: "dogwifhat",
    price: "0.00328400",
    change: "−2.14%",
    max: 5,
    color: "",
    watch: false,
    icon: "wif",
  },
  {
    symbol: "POPCAT",
    name: "Popcat",
    price: "0.00105600",
    change: "+8.26%",
    max: 10,
    color: "blue",
    watch: true,
    icon: "popcat",
  },
  {
    symbol: "MEW",
    name: "cat in a dogs world",
    price: "0.00003680",
    change: "−0.92%",
    max: 5,
    color: "",
    watch: false,
    icon: "mew",
  },
];

export const previewAccount = {
  margin: 2_000_000_000n,
  openInterest: "12.40 SOL",
  health: "Active",
};

export const previewDepth = [
  { impact: "−1.0%", sol: "60 SOL", width: 88, color: "#00ff8d" },
  { impact: "−0.5%", sol: "29 SOL", width: 48, color: "#00ff8d" },
  { impact: "−0.25%", sol: "14 SOL", width: 24, color: "#00ff8d" },
  { impact: "+0.25%", sol: "13 SOL", width: 22, color: "#ff766c" },
  { impact: "+0.5%", sol: "28 SOL", width: 47, color: "#ff766c" },
  { impact: "+1.0%", sol: "58 SOL", width: 85, color: "#ff766c" },
] as const;

export type DepthRow = (typeof previewDepth)[number];

export function matchesMarket(market: PreviewMarket, query: string) {
  return `${market.symbol} ${market.name}`
    .toLowerCase()
    .includes(query.toLowerCase()) || Boolean(market.mint?.includes(query));
}

export function changeClass(market: PreviewMarket) {
  if (market.change === "—") return "muted";
  return market.change.startsWith("+") ? "green" : "red";
}

export type Candle = [
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
];

export function previewCandles(market: PreviewMarket): Candle[] {
  const mark = Number(market.price);
  let seed = 421 + previewMarkets.indexOf(market) * 791;
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  let price = mark * 0.94;
  const candles = Array.from({ length: 340 }, (_, index): Candle => {
    const open = price;
    const regime = Math.sin(index / 24) * 0.19;
    const volatility = random() < 0.12 ? 2.6 : 1;
    price = Math.max(
      mark * 0.15,
      open + (random() - 0.5 + regime) * mark * 0.01 * volatility,
    );
    return [
      open,
      Math.max(open, price) + random() * mark * 0.004 * volatility,
      Math.min(open, price) - random() * mark * 0.004 * volatility,
      price,
      Math.min(1, (random() * 0.5 + 0.1) * volatility),
    ];
  });
  const shift = mark - price;
  return candles.map(([open, high, low, close, volume]) => [
    open + shift,
    high + shift,
    low + shift,
    close + shift,
    volume,
  ]);
}

export type PreviewVault = {
  market: string;
  capital: string;
  reserved: string;
  unreserved: string;
  allocationWidth: string;
  utilization: string;
  withdrawable: string;
};

export const previewVault: PreviewVault = {
  market: "BONK / SOL",
  capital: "24.00",
  reserved: "8 SOL",
  unreserved: "16 SOL",
  allocationWidth: "33.333%",
  utilization: "33.3%",
  withdrawable: "0 SOL",
};
