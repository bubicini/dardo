import { useState, type CSSProperties } from "react";
import type { Candle, DepthRow, PreviewMarket } from "../../preview/fixtures";
import { useChart } from "./use-chart";

const intervals = [
  [56, "5m"],
  [92, "15m"],
  [120, "1h"],
  [150, "4h"],
] as const;

export function Chart({
  market,
  candles,
  depthRows,
  active,
  onRisk,
  liveDepth,
}: {
  market: PreviewMarket;
  candles: readonly Candle[];
  depthRows: readonly DepthRow[];
  active: boolean;
  onRisk: () => void;
  liveDepth?: string;
}) {
  const [depth, setDepth] = useState(false);
  const { canvas, ohlc, range, reset } = useChart(
    candles,
    market.price,
    active,
  );
  if (liveDepth !== undefined && !candles.length) return (
    <div className="live-market-data">
      <div className="row between">
        <span id="chartOHLC">Historical candles unavailable</span>
        <button id="depthToggle" aria-pressed={depth} aria-controls="liveDepth" onClick={() => setDepth(!depth)}>Depth</button>
      </div>
      {depth && <div id="liveDepth" className="row between">
        <span>Estimated depth at 1% impact</span><b>{liveDepth}</b>
        <button id="riskLink" onClick={onRisk}>Risk ↗</button>
      </div>}
    </div>
  );
  return (
    <>
      <div className="chartbar">
        <div className="tabs" id="ranges">
          {intervals.map(([value, label]) => (
            <button
              key={value}
              data-range={value}
              className={range === value ? "active" : undefined}
              disabled={!candles.length}
              onClick={() => reset(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="row">
          <button
            id="depthToggle"
            aria-pressed={depth}
            onClick={() => setDepth(!depth)}
          >
            ▤ Depth
          </button>
          <button
            id="resetChart"
            disabled={!candles.length}
            title="Reset chart scale"
            onClick={() => reset()}
          >
            Reset
          </button>
          <button id="riskLink" onClick={onRisk}>
            Risk ↗
          </button>
        </div>
      </div>
      <div className={`chart-wrap${depth ? " with-depth" : ""}`} id="chartWrap">
        <div className="chartarea">
          <div className="chart-meta">
            <b id="chartSymbol">{market.symbol ? `${market.symbol} / SOL` : "Market unavailable"}</b>
            <span id="chartOHLC">{candles.length ? ohlc : "Historical candles unavailable"}</span>
          </div>
          {candles.length > 0 && <canvas
            id="chart"
            ref={canvas}
            tabIndex={0}
            aria-label="Sample candlestick chart in SOL"
          />}
        </div>
        <aside className="depth">
          <div className="row between">
            <b>Market depth</b>
            <button
              id="closeDepth"
              aria-label="Hide market depth"
              onClick={() => setDepth(false)}
            >
              ×
            </button>
          </div>
          {liveDepth !== undefined ? (
            <p className="tiny muted">PumpSwap 1% move estimate · {liveDepth}</p>
          ) : <><p className="tiny muted">Estimated AMM price impact</p>
          <div className="row between tiny muted">
            <span>Impact</span>
            <span>Est. SOL</span>
          </div>
          <div id="depthRows">
            {depthRows.map(({ impact, sol, width, color }) => (
              <div
                className="depthline"
                key={impact}
                style={{ "--w": `${width}%`, "--c": color } as CSSProperties}
              >
                <span>{impact}</span>
                <span>{sol}</span>
              </div>
            ))}
          </div>
          </>}
          <div className="footnote">
            Source depth and vault capacity are separate. No order-book
            matching.
          </div>
        </aside>
      </div>
      <div className="chart-footer">
        <span className="muted">SOL denomination</span>
        <span className="green">— Mark price</span>
      </div>
    </>
  );
}
