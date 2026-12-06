import type { ReactNode } from "react";

export function Disclosures({ diagnostics,alpha=false }: { diagnostics?: ReactNode;alpha?:boolean }) {
  const leverage = [
    "Use any leverage permitted by the market and your position size. The current single-source live implementation allows at most 10×.",
    diagnostics === undefined
      ? "The risk design supports tiers up to 100× only with eligible independent sources; those higher live tiers are not currently enabled."
      : "",
    "Market depth alone is not sufficient. You can lose all your margin plus opening fees, network costs and rent. Settlement uses the valid execution mark, not a guaranteed trigger price.",
  ].filter(Boolean).join(" ");
  return (
    <>
      <section id="disclosures" className="disclosures">
        <div>
          <div className="eyebrow">RISK &amp; DISCLOSURES</div>
          <h2>
            Your trade.
            <br />
            Your decision.
          </h2>
          <p>Leverage amplifies losses as well as gains.</p>
        </div>
        <div>
          <details open={true}>
            <summary>Leverage and liquidation</summary>
            <p>{alpha?"Alpha positions use virtual SOL and simulated marks, up to 100× under example limits. No live market eligibility is claimed. In real trading, high leverage can lose the entire margin plus fees; settlement depends on a valid authenticated mark.":leverage}</p>
          </details>
          <details>
            <summary>Liquidity, oracle and smart contract risk</summary>
            <p>
              LPs may lose capital. Deposits and withdrawals are locked while
              exposure remains open. Stale or invalid data may halt settlement
              and leave positions locked. Oracle publisher trust, software
              defects and infrastructure outages remain risks. Dardo is experimental and unaudited. {alpha?"The public Alpha is simulation-only; the experimental program is on Devnet.":"The program is Devnet-only."}
            </p>
          </details>
          <details>
            <summary>Responsibility and eligibility</summary>
            <p>
              You choose your position, margin and available leverage and are
              responsible for your trading decisions. Nothing on this site is
              financial advice or a promise of returns. Use only funds you can
              afford to lose. These disclosures do not waive rights or
              liabilities that cannot lawfully be excluded.
            </p>
          </details>
        </div>
      </section>
      <div className="technical-details">
        <details>
          <summary>Market health &amp; source diagnostics</summary>
          {diagnostics ?? <p>
            This demo has no connected feed. The deployed application will read
            the effective oracle state, price age, source pool, 30s and 300s
            TWAP values and coverage, divergence, depth, volatility, open
            interest, skew, reserves and admission limits from verified sources.
          </p>}
        </details>
        <details>
          <summary>Technical details &amp; limitations</summary>
          <p>
            {alpha?"Browser simulation reuses Dardo SDK integer arithmetic. Virtual collateral and reserves never move on-chain. The compiled V4 contract has been exercised in LiteSVM; live V4 execution is not accepted. No audit or Mainnet readiness is claimed.":"Native SOL collateral. Prices use 10¹⁸ fixed-point units; amounts use lamports. Opening and closing fees are rounded up, and position PnL is bounded. P0 maintenance is zero; bilateral funding, oracle quorum and intra-period LP share flows are not shipped. Registered single-source publishers are a trust boundary. No audit or Mainnet readiness is claimed."}
          </p>
          <p>
            Program ID:{" "}
            <span className="mono break">
              GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM
            </span>
          </p>
          <a
            href="https://explorer.solana.com/address/GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM?cluster=devnet"
            target="_blank"
            rel="noopener"
          >
            View program on Solana Explorer ↗
          </a>
        </details>
      </div>
    </>
  );
}
