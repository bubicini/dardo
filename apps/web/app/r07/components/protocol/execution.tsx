export function Execution({ live = false,alpha=false }: { live?: boolean;alpha?:boolean }) {
  return (
    <div id="execution" className="protocol-section">
      <div className="section-index">AUTHENTICATED EXECUTION</div>
      <h2>Valid prices. Explicit permissions.</h2>
      <p>
        {alpha?"The experimental Solana program uses a registered relay for authenticated settlement. This public Alpha does not send transactions.":"A registered relay signs market data. Dardo checks freshness and risk on-chain."}
      </p>
      <div className="pipeline">
        <div>
          <b>PumpSwap</b>
          <small>Validated pool snapshot</small>
        </div>
        <span>→</span>
        <div>
          <b>Oracle relay</b>
          <small>Signed observations</small>
        </div>
        <span>→</span>
        <div>
          <b>Solana program</b>
          <small>Risk + atomic settlement</small>
        </div>
      </div>
      <div className="state-grid">
        <div>
          <b className="muted">WARMUP</b>
          <p>Collecting price history. No price-dependent trading.</p>
        </div>
        <div>
          <b className="green">ACTIVE</b>
          <p>Fresh, coherent data. Admission remains conditional.</p>
        </div>
        <div>
          <b className="amber">REDUCE_ONLY</b>
          <p>No new positions. Valid-mark closes allowed.</p>
        </div>
        <div>
          <b className="red">HALTED</b>
          <p>Price-dependent actions stop. Free margin can be withdrawn.</p>
        </div>
      </div>
      <p className="footnote">
        Fast / slow TWAP: 30 / 300 seconds. Freshness limit: 15 seconds. A halt
        can leave positions open and LP shares locked. Settlement occurs at a
        valid execution mark, not continuously.
      </p>
      <div className="page-note">
        <div>
          <span className="index">SESSION PERMISSIONS</span>
          <h3>Trade without surrendering custody.</h3>
          <p>
            {alpha?"Owner-signed trading is the intended execution path. The browser Alpha uses no wallet or signatures.":live ? "Trading uses owner signatures. You can inspect and revoke an existing session in the trade ticket." :
              "Set a trading budget, revoke access anytime. Sessions cannot withdraw funds."}
          </p>
        </div>
      </div>
    </div>
  );
}
