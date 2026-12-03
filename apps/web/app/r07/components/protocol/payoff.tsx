import { PayoffExplorer } from "./payoff-explorer";
export function BoundedPayoff() {
  return (
    <div id="payoff" className="protocol-section">
      <div className="section-index">BOUNDED PAYOFF</div>
      <div className="split">
        <div>
          <h2>
            Know the bounds
            <br />
            before you enter.
          </h2>
          <p>
            Choose your margin. See your maximum loss and gross profit cap
            before trading.
          </p>
          <p>
            Fees are extra. Price gaps may consume your full margin; the profit
            cap is not guaranteed.
          </p>
          <div className="callout-line">
            <b>1 SOL</b> margin <span>×</span> <b>5×</b> leverage <span>=</span>{" "}
            <b className="green">5 SOL</b> exposure
          </div>
        </div>
        <PayoffExplorer />
      </div>
    </div>
  );
}
