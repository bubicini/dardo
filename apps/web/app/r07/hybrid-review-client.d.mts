export type HybridOpeningRequest = {
  owner: string; mint: string; side: "long" | "short"; margin: string; leverage: number; limitPrice: string;
  allowPair: boolean; allowVault: boolean; minProfitCap: string; minMatchedNotional: string; maxTotalOpenFee: string;
} & ({vaultProfitBps:string;vaultProfitReserve?:never}|{vaultProfitReserve:string;vaultProfitBps?:never});
export type HybridLeg = {
  kind: "pair" | "vault"; address: string; side: "long" | "short"; leverage: number; margin: string; notional: string;
  profitCap: string; openingFee: string; coClose: boolean; nonce: string; order?: string; maker?: string;
  makerMargin?: string; makerLeverage?: number; makerCap?: string; makerLimitPrice?: string; makerExpiry?: string;
};
export type HybridReview = {
  id: string; digest: string; expiresAt: number; quoteMark: string; networkFee: string; unsignedWire: string; executionAuthorized: false; submissionRequested?: true;
  review: { owner: string; mint: string; market: string; mode: string; side: "long" | "short"; margin: string; leverage: number; limitPrice: string;
    sequence: string; expiresAtSlot: string; legs: HybridLeg[]; matchedNotional: string; vaultNotional: string; profitCap: string;
    openingFees: string; rent: string; networkFeeBudget: string; maxWalletDebit: string };
};
export type HybridPairTerms = { nonce: string; makerSide: "long" | "short"; makerMargin: string; makerLeverage: number; takerMargin: string; takerLeverage: number; makerCap: string; takerCap: string; limitPrice: string; expiresAtSlot: string; atomicCloseConsent: true };
type LifecycleBase = { owner: string; mint: string };
export type HybridLifecycleRequest = LifecycleBase & (
  { action: "close-position"; address: string; minPayout: string } |
  { action: "close-pair"; address: string; minPayout: string; acceptCoClose: true } |
  { action: "cancel-order"; address: string } |
  { action: "place-order"; side: "long" | "short"; makerMargin: string; makerLeverage: number; takerMargin: string; takerLeverage: number; makerCap: string; takerCap: string; limitPrice: string; validForSlots: number; maxOpenFee: string; acceptCoClose: true }
);
type LifecycleDescription = LifecycleBase & { market: string; mode: string; address: string; networkFeeBudget: string; maxWalletDebit: string; executionAuthorized: false };
export type HybridLifecycleDescription = LifecycleDescription & (
  { action: "place-order"; coClose: true; terms: HybridPairTerms; notional: string; openingFee: string; escrow: string; rent: string; traderRent: string } |
  { action: "cancel-order"; coClose: false; maker: string; terms: HybridPairTerms; notional: string; escrow: string; fee: string; rent: string; minimumReviewedRefund: string } |
  { action: "close-position"; coClose: false; nonce: string; side: "long" | "short"; margin: string; leverage: number; notional: string; entry: string; profitCap: string; mark: string; pnl: string; closeFee: string; payout: string; reason: string; minPayout: string; sequence: string; expiresAtSlot: string } |
  { action: "close-pair"; coClose: true; maker: string; taker: string; terms: HybridPairTerms; entry: string; mark: string; notional: string; makerPnl: string; takerPnl: string; makerFee: string; takerFee: string; makerPayout: string; takerPayout: string; payout: string; minPayout: string; sequence: string; expiresAtSlot: string }
);
export type HybridLifecycleReview = Omit<HybridReview,"review"> & { review: HybridLifecycleDescription };
type InventoryBase = { address: string; side: "long" | "short"; margin: string; leverage: number; notional: string; profitCap: string };
export type HybridInventoryRow = InventoryBase & ({ kind: "position" | "pair"; entry: string } | { kind: "order"; escrow: string; limitPrice: string; expiresAtSlot: string });
export type HybridInventory = { owner: string; mint: string; context: number; slot: string; oracleStatus: "Active" | "Reduce only" | "Warmup" | "Stale" | "Halted"; active: boolean; complete: false; rows: HybridInventoryRow[]; market?: {mark:string;volatility:string;riskCap:number;maxReserve:string;maxNotional:string;openInterest:string;absoluteReserve?:true;reserveByTier?:Record<string,string>}; executionAuthorized: false };
export type HybridReceipt = { owner:string; mint:string; reviewId:string; signature:string; state:"PENDING"|"PENDING_UNKNOWN"|"EXPIRED_UNRESOLVED"|"FINALIZED_OK"|"FINALIZED_ERR"; slot?:number };
type ClientOptions = { fetcher?: typeof fetch; now?: () => number; connectedOwner: () => string | null };
type ReviewResult = { validated: true; executionAuthorized: false; reviewId: string; context: number; unitsConsumed: number };
type SignInput = { review: HybridReview | HybridLifecycleReview; acceptedDigest: string; acceptCoClose: boolean; signWire: (wire: string) => Promise<string> };
type Client = {
  prepare(body: HybridOpeningRequest): Promise<HybridReview>;
  prepare(body: HybridLifecycleRequest): Promise<HybridLifecycleReview>;
  inventory(body: {owner: string; mint: string}): Promise<HybridInventory>;
  readInventory(body: {owner: string; mint: string}): Promise<HybridInventory>;
  signAndValidate(input: SignInput): Promise<ReviewResult>;
  clear(): void;
};
export type ExecutionClient = Client & {
  prepareExecution(body: HybridOpeningRequest): Promise<HybridReview>;
  prepareExecution(body: HybridLifecycleRequest): Promise<HybridLifecycleReview>;
  signAndSubmit(input: SignInput & {acceptExecution:true}): Promise<ReviewResult & {receipt:HybridReceipt}>;
  receipt(reviewId?:string|null):Promise<HybridReceipt|null>;
  pendingReview():{owner:string;id:string}|null;
};
export function createHybridReviewClient(options: ClientOptions & {allowExecution:true}):ExecutionClient;
export function createHybridReviewClient(options: ClientOptions & {allowExecution?:false}):Client;
