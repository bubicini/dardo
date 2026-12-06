import { useState } from "react";
import { examplePayoff } from "../../preview/payoff";
import type { Side } from "../../preview/quote";
import {initialLedger,prepare,open,value} from "../../alpha/engine";
function alphaPayoff(side:Side,move:number){
 const start=initialLedger({EXAMPLE:10n**18n}),s=open(start,prepare(start,"EXAMPLE",side,50_000_000n,100)),p=s.positions[0];
 const q=(n:number)=>value({...s,marks:{EXAMPLE:p.entry*BigInt(10000+Math.round(n*100))/10000n}},p);
 const x=(n:number)=>65+(n+10)*429/20,y=(n:number)=>172-360*n;
 const path=Array.from({length:201},(_,i)=>i/10-10).map((n,i)=>(i?"L":"M")+x(n)+" "+y(Number(q(n).pnl)/1e9)).join(" ");const v=q(move);
 return {path,area:path+" L494 172 L65 172 Z",x:x(move),y:y(Number(v.pnl)/1e9),pnl:Number(v.pnl)/1e9,payout:Number(v.payout)/1e9,reason:v.reason==="VOLUNTARY"?"Voluntary":v.reason};
}

export function PayoffExplorer({alpha=false}:{alpha?:boolean}={}) {
  const [side, setSide] = useState<Side>("long");
  const [move, setMove] = useState(alpha?0.4:20);
  const payoff = alpha?alphaPayoff(side,move):examplePayoff(side, move);
  return (
    <div className="payoff-demo">
      <div className="row between">
        <div>
          <span className="index">PAYOFF EXPLORER</span>
          <h3>{alpha?"0.05 SOL · 100× · demo terms":"1 SOL · 5× · default terms"}</h3>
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
            {alpha?"+0.4 SOL":"+4 SOL"}
          </text>
          <text x="53" y="176" textAnchor="end">
            0
          </text>
          <text x="53" y={alpha?194:212} textAnchor="end">
            {alpha?"−0.05 SOL":"−1 SOL"}
          </text>
          <text x="65" y="230" textAnchor="middle">
            {alpha?"−10%":"−100%"}
          </text>
          <text x="279.5" y="230" textAnchor="middle">
            0%
          </text>
          <text x="494" y="230" textAnchor="end">
            {alpha?"+10%":"+100%"}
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
        min={alpha?-10:-99}
        max={alpha?10:100}
        step={alpha?0.1:1}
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
        {alpha?"Illustrative terminal-mark SDK calculation, not a price path. Virtual payout excludes the opening fee (0.003 SOL). No actual funds.":"Educational terminal-mark example, not a price path or a forecast. Payout excludes the opening fee (0.003 SOL), network fees and rent. Third-party KO reward may reduce payout."}
      </p>
    </div>
  );
}
