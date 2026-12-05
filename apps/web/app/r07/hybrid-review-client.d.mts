export type HybridOpeningRequest = {
  owner: string; mint: string; side: "long" | "short"; margin: string; leverage: number; limitPrice: string;
  allowPair: boolean; allowVault: boolean; vaultProfitBps: string; minProfitCap: string; minMatchedNotional: string; maxTotalOpenFee: string;
};
export type HybridLeg = {
  kind: "pair" | "vault"; address: string; side: "long" | "short"; leverage: number; margin: string; notional: string;
  profitCap: string; openingFee: string; coClose: boolean; nonce: string; order?: string; maker?: string;
  makerMargin?: string; makerLeverage?: number; makerCap?: string; makerLimitPrice?: string; makerExpiry?: string;
};
export type HybridReview = {
  id: string; digest: string; expiresAt: number; quoteMark: string; networkFee: string; unsignedWire: string; executionAuthorized: false;
  review: { owner: string; mint: string; market: string; mode: string; side: "long" | "short"; margin: string; leverage: number; limitPrice: string;
    sequence: string; expiresAtSlot: string; legs: HybridLeg[]; matchedNotional: string; vaultNotional: string; profitCap: string;
    openingFees: string; rent: string; networkFeeBudget: string; maxWalletDebit: string };
};
export function createHybridReviewClient(options: { fetcher?: typeof fetch; now?: () => number; connectedOwner: () => string | null }): {
  prepare(body: HybridOpeningRequest): Promise<HybridReview>;
  signAndValidate(input: { review: HybridReview; acceptedDigest: string; acceptCoClose: boolean; signWire: (wire: string) => Promise<string> }): Promise<{ validated: true; executionAuthorized: false; reviewId: string; context: number; unitsConsumed: number }>;
  clear(): void;
};
