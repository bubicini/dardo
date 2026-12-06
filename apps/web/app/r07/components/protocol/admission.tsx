export function Admission({ live = false,alpha=false }: { live?: boolean;alpha?:boolean }) {
  if(alpha)return <div id="adaptive" className="protocol-section"><div className="section-index">ADAPTIVE ADMISSION</div><div className="split"><div><h2>Leverage follows<br/>the market.</h2><p>Real execution requires fresh authenticated prices, executable depth, reserves and risk approval.</p><p>Reported liquidity is useful for discovering markets, not proof of execution safety.</p></div><div className="tier-sheet"><div className="index">ALPHA EXAMPLE LIMITS</div><div className="tier-row"><b>100×</b><div><strong>Simulated leverage ceiling</strong><span>5 SOL maximum notional · 0.4 SOL maximum profit reserve</span></div></div><div className="tier-row"><b>$10k</b><div><strong>Reported liquidity filter</strong><span>GeckoTerminal market discovery · not live admission</span></div></div><p className="footnote">Live trading is disabled. These are illustrative demo parameters, not approved economic policy for Mainnet.</p></div></div></div>;
  const sourceCap = live ? "Current Devnet source cap: 10×." :
    "Current source cap: 10×. The 25×, 50× and 100× tiers require independent sources and future validation; not available for live trades today.";
  const depth = "Depth is the estimated cost of a 1% price move on the weaker side, not TVL. Tier thresholds are experimental and admission can be more restrictive.";
  return (
    <div id="adaptive" className="protocol-section">
      <div className="section-index">ADAPTIVE ADMISSION</div>
      <div className="split">
        <div>
          <h2>
            Leverage follows
            <br />
            the market.
          </h2>
          <p>
            Liquidity and market risk determine how much leverage you can use.
          </p>
          <p>Choose the highest tier your market and position qualify for.</p>
        </div>
        <div className="tier-sheet">
          <div className="index">CURRENT LIVE RISK TIERS</div>
          <div className="tier-row">
            <b>5×</b>
            <div>
              <strong>≥ 10 SOL depth</strong>
              <span>
                ≥ 1h age · ≤ 500 bps volatility · ≤ 30% projected utilization
              </span>
            </div>
          </div>
          <div className="tier-row">
            <b>10×</b>
            <div>
              <strong>≥ 50 SOL depth</strong>
              <span>
                ≥ 6h age · ≤ 300 bps volatility · ≤ 40% projected utilization
              </span>
            </div>
          </div>
          <p className="footnote">
            {`${sourceCap} ${depth}`}
          </p>
        </div>
      </div>
    </div>
  );
}
