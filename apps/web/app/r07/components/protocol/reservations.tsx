// R07 reservation explainer, with explicit Alpha-only presentation.
import type { Navigate } from "../../navigation";
export function Reservations({ navigate, alpha=false }: { navigate: Navigate;alpha?:boolean }) {
  return (
    <div id="reserve" className="protocol-section">
      <div className="section-index">{alpha?"RESERVED LIQUIDITY":"ISOLATED LIQUIDITY"}</div>
      <div className="split reverse">
        <div>
          <h2>
            Profit reserved.
            <br />
            Market by market.
          </h2>
          <p>
            {alpha?"The Alpha uses shared virtual capital. Every position allocates a finite gross profit reserve.":"Every position reserves its maximum gross profit from its market’s vault."}
          </p>
          <p>Settlement releases that reservation and credits the owner.</p>
          <button
            data-go="vaults"
            onClick={() => navigate("vaults")}
            className="text-button"
          >
            Explore liquidity vaults →
          </button>
        </div>
        <div className="reserve-diagram">
          <div className="row between">
            <span className="index">EXAMPLE ALLOCATION</span>
            <b>24 SOL</b>
          </div>
          <div
            className="reserve-visual"
            role="img"
            aria-label="8 of 24 SOL reserved; 16 SOL unreserved"
          >
            <div className="reserve-top">
              <span>Reserved</span>
              <span>Unreserved</span>
            </div>
            <div className="reserve-track">
              <i></i>
              <span className="reserve-marker"></span>
            </div>
            <div className="reserve-ticks">
              <span>0</span>
              <span>8 SOL</span>
              <span>24 SOL</span>
            </div>
          </div>
          <div className="reserve-numbers">
            <div>
              <strong className="green">8 SOL</strong>
              <span>Reserved for trader profits</span>
            </div>
            <div>
              <strong>16 SOL</strong>
              <span>Unreserved capital</span>
            </div>
          </div>
          <div className="flow-mini">
            <div>
              Trader margin <b>→</b> Margin vault
            </div>
            <div>
              Maximum profit <b>→</b> LP reservation
            </div>
            <div>
              Settlement <b>→</b> Owner ledger
            </div>
          </div>
          <p className="footnote">
            {alpha?"Illustrative allocation only, not the current virtual vault balance. Real LP operations are disabled.":"Unreserved ≠ withdrawable. LP changes are locked while exposure remains open. LPs bear market losses."}
          </p>
        </div>
      </div>
    </div>
  );
}
