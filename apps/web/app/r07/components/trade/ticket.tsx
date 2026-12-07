import type { PreviewQuote, Side } from "../../preview/quote";
import type { ReactNode,CSSProperties } from "react";
import type {PreviewMarket} from "../../preview/fixtures";
import {TokenIcon} from "../brand/token-icon";

export function Ticket({
  side,
  margin,
  available,
  availableLabel = "Free margin",
  availableHint,
  leverage,
  limit,
  quote,
  onSide,
  onMargin,
  onLeverage,
  onMax,
  onReview,
  walletActions,
  session,
  maxEnabled = true,
  capacityReserved = false,
  marketCap = false,
  compactDemo = false,
  market,
}: {
  side: Side;
  margin: string;
  available: string;
  availableLabel?: string;
  availableHint?: string;
  leverage: number;
  limit: number;
  quote: PreviewQuote;
  onSide: (side: Side) => void;
  onMargin: (margin: string) => void;
  onLeverage: (leverage: number) => void;
  onMax: () => void;
  onReview: () => void;
  walletActions?: ReactNode;
  session?: string;
  maxEnabled?: boolean;
  capacityReserved?: boolean;
  marketCap?: boolean;
  compactDemo?: boolean;
  market?: PreviewMarket;
}) {
  if(compactDemo)return <aside className="panel ticket hybrid-ticket r17-ticket" data-side={side} data-story-reveal="" aria-label="Alpha trade ticket">
    <div className="ticket-head"><h2>Trade</h2><span className="muted tiny">Isolated margin</span></div>
    <div className="seg"><button id="long" type="button" aria-pressed={side==="long"} onClick={()=>onSide("long")}>Long</button><button id="short" type="button" className="short" aria-pressed={side==="short"} onClick={()=>onSide("short")}>Short</button></div>
    <label className="field hybrid-amount"><span>Margin · SOL</span><input id="margin" aria-label="Margin in SOL" inputMode="decimal" placeholder="0.00" autoComplete="off" spellCheck={false} value={margin} onChange={e=>onMargin(e.target.value)}/></label>
    <div className="row between tiny muted alpha-available"><span>{availableLabel} · {available}</span><button id="max" disabled={!maxEnabled} onClick={onMax}>Max</button></div>
    <div className="row between lev-head"><label htmlFor="levSlider">Leverage</label><b className="green" id="leverageText">{leverage}×</b></div>
    <div className="hybrid-detent-slider r17-leverage" style={{"--lev":((leverage-1)/Math.max(1,limit-1)*100)+"%"} as CSSProperties}><div className="r17-slider-glint" aria-hidden="true">{Array.from({length:6},(_,i)=><i key={i} style={{"--spark":i} as CSSProperties}/>)}</div><input className="slider" id="levSlider" type="range" min={1} max={Math.max(1,limit)} step={1} value={leverage} aria-label="Leverage" aria-valuetext={leverage+" times"} onChange={e=>onLeverage(e.target.valueAsNumber)}/></div>
    <div className="quote hybrid-summary">
      <div className="row between"><span>Position size</span><b id="qNotional">{quote.notional}</b></div>
      <div className="row between"><span>Max loss + opening fee</span><b id="qLoss">{quote.loss}</b></div>
      <div className="row between"><span>Funded profit reserve</span><b className="green" id="qProfit">{quote.profit}</b></div>
      <div className="row between"><span>Est. liquidation price</span><b id="qKO">{quote.liquidation}</b></div>
    </div>
    <button className={`primary hybrid-open${side==="short"?" is-short":""}`} id="submit" type="button" disabled={quote.disabled} onClick={onReview}>{quote.disabled||!market?quote.action:<><span>{side==="long"?"Long":"Short"}</span><TokenIcon market={market}/><span>{market.symbol}</span></>}</button>
    <div className="row between tiny muted alpha-trade-context"><span>Virtual SOL</span></div>
    <details id="quoteDetails"><summary><span>Fees &amp; details</span><span id="qFeeTotal" className="muted">{quote.totalFee}</span></summary><div className="stack" style={{paddingTop:12}}><div className="row between"><span>Open / close fee est.</span><b id="qFee">{quote.fee}</b></div><div className="row between"><span>Profit cap price</span><b id="qCap">{quote.capPrice}</b></div><p className="detail-note">Virtual amounts. Gross profit reserve before fees; not guaranteed. Settlement uses the simulated mark.</p></div></details>
    {walletActions}
  </aside>;
  return (
    <aside className="panel ticket">
      <div className="ticket-head">
        <h2>Trade</h2>
        <span className="muted tiny">Isolated margin</span>
      </div>
      <div className="seg">
        <button
          id="long"
          aria-pressed={side === "long"}
          onClick={() => onSide("long")}
        >
          Long
        </button>
        <button
          className="short"
          id="short"
          aria-pressed={side === "short"}
          onClick={() => onSide("short")}
        >
          Short
        </button>
      </div>
      <div className="field trade-amount">
        <div className="row between">
          <label htmlFor="margin" className="muted">
            Amount
          </label>
          <button id="max" disabled={!maxEnabled} onClick={onMax}>
            Max
          </button>
        </div>
        <div className="row trade-amount-input">
          <input
            id="margin"
            placeholder="0.00"
            autoComplete="off"
            spellCheck={false}
            inputMode="decimal"
            value={margin}
            aria-label="Margin in SOL"
            onChange={(event) => onMargin(event.target.value)}
          />
          <b className="muted">SOL</b>
        </div>
        <div className="row between tiny muted">
          <span title={availableHint}>{availableLabel}</span>
          <span>{available}</span>
        </div>
      </div>
      <div className="row between lev-head">
        <label htmlFor="levSlider">Leverage</label>
        <b className="green" id="leverageText">
          {limit ? `${leverage}×` : "—"}
        </b>
      </div>
      <input
        className="slider"
        id="levSlider"
        type="range"
        min={1}
        max={Math.max(1, limit)}
        disabled={limit === 0}
        value={leverage}
        step={1}
        aria-label="Leverage"
        onChange={(event) => onLeverage(event.target.valueAsNumber)}
      />
      <div className="row between tiny muted lev-ends">
        <span>1×</span>
        <span id="limitText">{limit ? `${limit}× max` : capacityReserved ? "New entries limited" : "Leverage unavailable"}</span>
      </div>
      <div className="quote" id="quote">
        <div className="row between">
          <span>Position size</span>
          <b id="qNotional">{quote.notional}</b>
        </div>
        <div className="row between">
          <span>{marketCap ? "Est. liquidation cap" : "Est. liquidation price"}</span>
          <b id="qKO">{quote.liquidation}</b>
        </div>
        <div className="risk-pair">
          <div>
            <span className="label">Max loss¹</span>
            <b className="red" id="qLoss">
              {quote.loss}
            </b>
          </div>
          <div>
            <span className="label">Profit cap²</span>
            <b className="green" id="qProfit">
              {quote.profit}
            </b>
          </div>
        </div>
      </div>
      <button
        className={`primary${side === "short" ? " is-short" : ""}`}
        id="submit"
        disabled={quote.disabled}
        onClick={onReview}
      >
        {quote.action}
      </button>
      {capacityReserved && <p className="capacity-note">Profit reserves allocated. Existing positions can still be closed when the oracle is available.</p>}
      <details id="quoteDetails">
        <summary>
          <span>Fees &amp; details</span>
          <span id="qFeeTotal" className="muted">
            {quote.totalFee}
          </span>
        </summary>
        <div className="stack" style={{ paddingTop: 12 }}>
          <div className="row between">
            <span>Open / close fee est.</span>
            <b id="qFee">{quote.fee}</b>
          </div>
          <div className="row between">
            <span>{marketCap ? "Profit target cap" : "Profit cap price"}</span>
            <b id="qCap">{quote.capPrice}</b>
          </div>
          <div className="row between">
            <span>Reserved max profit</span>
            <b id="qReserve">{quote.profit}</b>
          </div>
          <div className="row between">
            <span>Session</span>
            <b>{session ?? "Not authorized"}</b>
          </div>
          <p className="detail-note">
            ¹ Includes opening fee, excludes network fees and rent. ² Gross
            profit cap before fees; it may not be reachable. Liquidation is
            estimated and settles at a valid execution mark, not necessarily
            first touch.
          </p>
        </div>
      </details>
      {walletActions}
    </aside>
  );
}
