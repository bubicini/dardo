import { useState } from "react";
import { examplePayoff } from "../../preview/payoff";
import type { Side } from "../../preview/quote";

export function PayoffExplorer() {
  const [side, setSide] = useState<Side>("long");
  const [move, setMove] = useState(20);
  const payoff = examplePayoff(side, move);
  return (
    <div className="payoff-demo">
      <div className="row between">
        <div>
          <span className="index">PAYOFF EXPLORER</span>
          <h3>1 SOL · 5× · default terms</h3>
        </div>
        <div className="mini-seg">
          <button
            id="pLong"
            aria-pressed={side === "long"}
            onClick={() => setSide("long")}
          >
            Long
          </button>
          <button
            id="pShort"
            aria-pressed={side === "short"}
            onClick={() => setSide("short")}
          >
            Short
          </button>
        </div>
      </div>
      <svg
        id="payoffChart"
        viewBox="0 0 520 252"
        role="img"
        aria-label="Bounded gross position PnL against percentage price change"
      >
        <defs>
          <linearGradient id="payFill" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#00ff8d" stopOpacity=".11" />
            <stop offset="1" stopColor="#00ff8d" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke="#262b29" strokeWidth="1">
          <path d="M65 28H494 M65 64H494 M65 100H494 M65 136H494 M65 172H494 M65 208H494" />
          <path d="M65 28V208 M172.25 28V208 M279.5 28V208 M386.75 28V208 M494 28V208" />
        </g>
        <g fill="#a4a4ac" fontSize="11" fontFamily="Arial">
          <text x="53" y="32" textAnchor="end">
            +4 SOL
          </text>
          <text x="53" y="176" textAnchor="end">
            0
          </text>
          <text x="53" y="212" textAnchor="end">
            −1 SOL
          </text>
          <text x="65" y="230" textAnchor="middle">
            −100%
          </text>
          <text x="279.5" y="230" textAnchor="middle">
            0%
          </text>
          <text x="494" y="230" textAnchor="end">
            +100%
          </text>
          <text x="279.5" y="246" textAnchor="middle" fontSize="10">
            Price change
          </text>
        </g>
        <path id="payArea" d={payoff.area} fill="url(#payFill)" />
        <path
          id="payPath"
          d={payoff.path}
          stroke="#00ff8d"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <circle
          id="payPoint"
          cx={payoff.x}
          cy={payoff.y}
          r="4.5"
          fill="#060607"
          stroke="#00ff8d"
          strokeWidth="2.5"
        />
      </svg>
      <div className="row between">
        <label htmlFor="priceMove" className="muted">
          Price move
        </label>
        <b id="moveText">{`${move > 0 ? "+" : ""}${move}%`}</b>
      </div>
      <input
        id="priceMove"
        className="slider"
        type="range"
        min="-99"
        max="100"
        step="1"
        value={move}
        onChange={(event) => setMove(event.target.valueAsNumber)}
      />
      <div className="payoff-values">
        <div>
          <span>Gross PnL</span>
          <b id="payPnl" className={payoff.pnl < 0 ? "red" : "green"}>
            {`${payoff.pnl > 0 ? "+" : ""}${payoff.pnl} SOL`}
          </b>
        </div>
        <div>
          <span>Est. net payout</span>
          <b id="payNet">{`${payoff.payout} SOL`}</b>
        </div>
        <div>
          <span>Settlement condition</span>
          <b id="payReason">{payoff.reason}</b>
        </div>
      </div>
      <p className="footnote">
        Educational terminal-mark example, not a price path or a forecast.
        Payout excludes the opening fee (0.003 SOL), network fees and rent.
        Third-party KO reward may reduce payout.
      </p>
    </div>
  );
}
