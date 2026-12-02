# V2 protocol specification

P0 supports bounded long and short positions with native SOL margin, isolated
market LP capital, exact maximum-profit reservations, adaptive admission and
settlement at the current valid mark. The playground is localnet or Devnet.
P1 adds real PumpSwap data, a second visible market and proposals in the UI.
P2 includes bilateral funding, oracle quorum and intra-period LP share flows.
The normative source is [Master V2](../MASTER_PROMPT_V2_CODEX.md).

## Integer units and settlement

Money, shares and notional use u64 lamports or share units. Prices are u128
integers scaled by 10^18 SOL per token. A position snapshots margin M, leverage
L, entry, direction, N=M×L, reserve R=M×cap, close fee, KO budget and keeper
reward cap. Admission uses M≥10,000 lamports, 1≤L≤100, 1≤cap≤4, N≤10^15
lamports and 1≤price≤10^23. These experimental bounds are used for all entry
prices and marks. N times any admissible price delta is at most 10^38 and fits
u128. Gross payout is at most 5M, which fits u64. TWAP uses up to 64 observations
over at most 300 seconds. The total weighted sum fits u128.

For both sides, use the signed price change multiplied by N and divided by
entry. Floor positive magnitudes and ceil loss magnitudes, then clamp PnL to
[−M,R]. Gross equals M+PnL. Opening and closing fees ceil N×bps/10,000. Opening
fee is an additional free-margin debit. Close fee is capped at gross. P0
maintenance is zero. A loss plus the effective close fee at or above
floor(M×KO_bps/10,000) gives KO, profit equal to R gives CAP, and other closes
are voluntary. The creation quote rejects a position already at KO at entry.
For the permissionless KO route only, the reward is the smaller of the configured
reward cap and floor((gross−close_fee)/10). Owner and session closes have zero
reward. Net payout goes to the position owner's free ledger.
Defaults for fixtures are cap 4, open/close fees 6 bps, KO 8,500 bps and
reward cap 10,000,000 lamports. P0 never accrues a trader debt. Opening and
network fees are additional costs.

## Accounting transitions

| Transition | Physical balances | Accounted balances |
|---|---|---|
| Deposit margin | Owner transfers to MarginVault | Credit owner free |
| Withdraw margin | MarginVault sends to owner | Debit available owner free |
| Subscribe LP | Owner transfers to MarketVault | Raise V and mint shares proportionally |
| Redeem LP | MarketVault sends assets to owner | Reduce V and burn shares proportionally |
| Open | Move opening fee from MarginVault to FeeVault | Move M from free to locked, book R and gross OI |
| Settle | Move bounded PnL between vaults. Payout remains in MarginVault. Send fee and eligible reward to their destinations | Remove M from locked, credit payout to free, adjust V by negative PnL, release R and directional OI exactly once |

Vaults are program-owned and rent is excluded. Spendable balances must cover
their accounted balances. Donations stay outside the ledgers and NAV. LP
subscriptions and redemptions require both reserves and OI to be zero. First
issuance is one share unit per lamport. Further issue and redemption round down,
enforce signed minima, and allocate the remaining assets to the final redemption.
A depleted pool with outstanding shares cannot accept subscriptions. P0 leaves
economic recapitalization out of scope.

For settlement of a profitable position with pnl≤R_i,
V'−R_total' = (V−R_total)+(R_i−pnl) ≥ V−R_total. Losing positions add their bounded
loss to V. Utilization is applied when admitting new positions. Recomputing
utilization after a loss to LPs cannot release or alter other reserves.

## Accounts and authority

| State | PDA seeds after fixed prefix | Role |
|---|---|---|
| GlobalConfig | `config` | Governance sets separately scoped authorities and risk bounds |
| Market | `market`, mint, quote, version | Admin activates a unique proposed market |
| Vaults | `lp_vault`, `margin_vault`, or `fee_vault`, market | Program owns each vault and checks market association |
| UserMargin | `user_margin`, market, owner | Owner funds and withdraws. Persistent position counter |
| LpPosition | `lp_position`, market, owner | Owner subscribes and redeems at flat NAV |
| Position | `position`, UserMargin, nonce | Owner or eligible session opens and voluntarily closes. Public settlement needs current KO or CAP |
| PriceFeed | `feed`, market | Registered oracle publishes ordered observations |
| SessionAuthority | `session`, UserMargin | Owner authorizes and revokes. Checked generation, scope, expiry and spend |

Seeds use canonical bumps and little-endian integer components. Freeze layouts,
payer and close recipient in the Gate 2 IDL; owner association must survive
session changes. Cancellations, substituted accounts or nonce reuse must fail
before protocol state changes. Every price-dependent instruction validates the
feed and applicable quote limits on-chain.

## Gate 2 account layout and fixture boundary

The existing `market` proposal PDA holds market identity. The `market-book`
PDA keyed by that proposal holds custody and risk aggregates. The program
creates three distinct program-owned vaults per market. Addresses use
`lp-vault`, `margin-vault` and `fee-vault` with the proposal public key.
`user-margin` and `lp-position` add the owner public key. A `position`
adds its little-endian nonce to the user-margin public key. Its rent returns
to the ledger owner, including during permissionless settlement. The
user-margin account persists with its next unused nonce.

| Account | Bytes including discriminator |
|---|---:|
| MarketBook | 153 |
| NativeVault | 40 |
| UserMargin | 96 |
| LpPosition | 80 |
| TradePosition | 137 |
| FixtureFeed | 104 |

Create vaults with the configured admin, then fund the LP vault and publish
the first price before activating trading. The admin activates. The admin or
risk authority may pause new positions. The owner can withdraw free margin
while paused. Closures still require a valid fresh mark.

The separate SBF file under `target/fixtures/` enables `gate2-fixtures`.
Market vault initialization and fixture publishing require that feature.
Each market has its own `fixture-feed` PDA and a publisher set at market
initialization. Updates require that signer, a positive bounded price and
the next sequence. Price-dependent instructions compare the reception time
against the on-chain clock and accept a mark up to 15 seconds old. The fixed
depth, age and volatility inputs are deterministic fixture parameters.
Live trading requires the oracle integration and risk controls in Gate 3.

An open intent binds the nonce, feed sequence, deadline slot, side-specific
price limit and maximum opening fee. A voluntary close binds the feed
sequence, deadline and minimum payout. The same settlement logic evaluates
the on-chain mark for third-party settlement. The protocol checks spendable
balances after transfers, with rent excluded and unsolicited donations left
outside accounted balances.

## Gate 3B registered markets and delegated orders

A registered market reuses the proposal, book, vaults and trading math. The
program creates either a fixture feed or a registered feed with that book.
The default program rejects fixture creation and pricing. The registered publisher cannot act on positions in that market, including through the keeper or a delegated session. The registered
feed uses the zero-copy layout to keep the full ring below the BPF stack
limit. The [risk model](RISK_MODEL.md) documents the source trust boundary
and breaker thresholds.

A persistent `session` PDA is derived from the owner's `user-margin` PDA.
Authorization and revocation both advance the generation. Management and
delegate trades bind the expected generation. A grant expires at an
exclusive slot boundary within 216,000 slots of authorization. It controls
open and close independently and limits margin, notional, leverage and
order count. Opening charges margin plus opening fee to the cumulative
budget. Closing consumes an order and preserves spend. The account has no
close or reset instruction. The owner remains able to trade and revoke.

The delegated signer authorizes the trade. The position rent payer must
sign its funding, and the transaction fee payer is a separate Solana
transaction role. On settlement, the owner ledger receives the payout and
the position rent goes to the owner. Delegates cannot call owner-only
funding or withdrawal paths. The loopback UI can show permissions and
prepare a revocation signed by the owner wallet. It holds no session keys.
