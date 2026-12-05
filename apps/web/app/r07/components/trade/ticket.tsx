import type { PreviewQuote, Side } from "../../preview/quote";
import type { ReactNode } from "react";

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
}) {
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
