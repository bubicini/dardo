# Experimental risk parameters

Depth is estimated cost to move the price 1% on the weaker side, in lamports.
Age is source age in seconds. Volatility is the maximum consecutive valid mark
deviation over five minutes, expressed in bps. Select the greatest eligible
tier whose leverage is within all configured caps and whose post-trade
utilization fits. Values are experimental.

| Leverage | Minimum depth (SOL) | Minimum source age | Max vol (bps) | Max utilization (bps) |
|---|---:|---:|---:|---:|
| 5× | 10 | 3,600 | 500 | 3,000 |
| 10× | 50 | 21,600 | 300 | 4,000 |
| 25× | 250 | 86,400 | 150 | 5,000 |
| 50× | 1,000 | 604,800 | 75 | 5,500 |
| 100× | 5,000 | 2,592,000 | 25 | 6,000 |

Each position has N≤depth/4. Projected gross OI is bounded by depth and 2V.
Projected absolute skew is limited by depth/2. Admission requires healthy
authenticated inputs and exact reserved capacity without relying on display
rounding. A valid single source has a 10× cap. 100× is available only in a
labelled fixture or with eligible independent sources.

Gate 3 starting thresholds for replay tests: 5 s cadence, 30/300 s TWAP,
10 s max observation gap, 15 s source and reception age, 64 observations and
three coherent updates to clear a breaker. Use 100/200 bps spot/fast and
fast/slow bounds for ACTIVE, increasing to 300/400 bps as the HALTED boundary.
Above an ACTIVE bound with a still fresh usable mark, allow REDUCE_ONLY.
HALTED blocks price-dependent instructions. WARMUP awaits adequate history.
Recovery checks source ordering, coverage, divergence and freshness every
time. The Gate 3B ring integrates both windows to the execution clock. Samples
must advance by at least five seconds. A gap above ten seconds clears
coverage. The latest covered interval may extend to the freshness limit
of fifteen seconds. Coherent updates count toward recovery only with both
windows covered and divergences within ACTIVE bounds. A false source
validity attestation or zero depth clears the history and halts pricing.
Observed five-minute volatility is the higher of the publisher's value and
the measured peak between consecutive observations. A halt can leave
positions open and LP shares locked. Free margin remains withdrawable.

Source registration requires both the market admin and risk authority.
It binds the market, pool, program, network, version, creation time and
distinct publisher. Cross-chain source slots are ordered within the
registered network. Price updates attest the off-chain snapshot. The
program enforces the identity and risk bounds, while external verification
of pool layout and data provenance belongs to the Gate 4 integration.
