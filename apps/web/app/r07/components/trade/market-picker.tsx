import { useEffect, useRef, useState } from "react";
import {
  changeClass,
  matchesMarket,
  type PreviewMarket,
} from "../../preview/fixtures";
import { TokenIcon } from "../brand/token-icon";
import { mintPattern } from "../../live/market-data";

export function MarketPicker({
  market,
  markets,
  active,
  onSelect,
  onResolve,
  lookup,
  onToggleWatch,
}: {
  market: PreviewMarket;
  markets: readonly PreviewMarket[];
  active: boolean;
  onSelect: (symbol: PreviewMarket["symbol"]) => void;
  onResolve?: (mint: string) => void;
  lookup?: string;
  onToggleWatch?: (mint:string)=>void;
}) {
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [watchOnly, setWatchOnly] = useState(false);
  const visible = markets.filter(
    (item) => (!watchOnly || item.watch) && matchesMarket(item, query),
  );

  function closeAndReturnFocus() {
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!active) {
      setOpen(false);
      return;
    }
    if (open) searchField.current?.focus();

    function outside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !picker.current?.contains(event.target)
      )
        setOpen(false);
    }
    function keyDown(event: KeyboardEvent) {
      const editing =
        event.target instanceof HTMLElement &&
        (event.target.matches("input, textarea, select") ||
          event.target.isContentEditable);
      if (
        event.key === "/" &&
        !editing &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        if (open) searchField.current?.focus();
        else setOpen(true);
      }
      if (open && event.key === "Escape") {
        event.preventDefault();
        closeAndReturnFocus();
      }
    }

    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", keyDown);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", keyDown);
    };
  }, [active, open]);

  return (
    <div className="market-picker" ref={picker}>
      <button
        className="market-title"
        id="marketTrigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="marketMenu"
        ref={trigger}
        onClick={() => (open ? closeAndReturnFocus() : setOpen(true))}
      >
        <TokenIcon market={market} id="mainToken" />
        <span className="market-names">
          <strong id="marketTitle">{market.symbol ? `${market.symbol} / SOL` : "Market unavailable"}</strong>
          <span className="muted tiny" id="marketName">
            {market.name}{market.watchOnly?" · Watch only":""} <span className="r18-picker-leverage">{market.max?market.max+"×":""}</span>
          </span>
        </span>
        <span className="chevron" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
        </span>
      </button>
      <div
        className="market-menu"
        id="marketMenu"
        role="dialog"
        aria-label="Find a memecoin"
        hidden={!open}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const rows = Array.from(
            results.current?.querySelectorAll<HTMLButtonElement>("button") ??
              [],
          );
          if (!rows.length) return;
          event.preventDefault();
          const current = rows.findIndex(
            (row) => row === document.activeElement,
          );
          const direction = event.key === "ArrowDown" ? 1 : -1;
          const next =
            current === -1
              ? direction === 1
                ? 0
                : rows.length - 1
              : (current + direction + rows.length) % rows.length;
          rows[next].focus();
        }}
      >
        <div className="rail-head">
          <div className="search">
            <span className="muted">⌕</span>
            <input
              id="search"
              placeholder="Find a memecoin"
              aria-label="Search markets"
              ref={searchField}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
        <div className="tabs" id="filter">
          <button
            className={!watchOnly ? "active" : undefined}
            data-filter="all"
            onClick={() => setWatchOnly(false)}
          >
            All
          </button>
          <button
            className={watchOnly ? "active" : undefined}
            data-filter="watch"
            onClick={() => setWatchOnly(true)}
          >
            Watchlist
          </button>
        </div>
        <div id="marketlist" ref={results}>
          {visible.map((item) => (
            <div className="r19-picker-row" key={item.mint??item.symbol}><button
              type="button"
              className={`market${(market.mint ?? market.symbol) === (item.mint ?? item.symbol) ? " selected" : ""}`}
              data-market={item.symbol}
              aria-label={item.watchOnly && item.mint ? `Observe ${item.symbol} ${item.mint}` : `Select ${item.symbol}`}
              onClick={() => {
                onSelect(item.mint ?? item.symbol);
                closeAndReturnFocus();
              }}
            >
              <TokenIcon market={item} />
              <span className="grow">
                <strong>{item.symbol}</strong>{" "}
                <span className="pill">{item.watchOnly ? "Watch only" : item.max ? `${item.max}×` : "—"}</span>
                <span className="sub">{item.name}{item.watchOnly && item.mint ? ` · ${item.mint.slice(0, 4)}…${item.mint.slice(-4)}` : ""}</span>
              </span>
              <span className="price mono">
                {item.price}
                <span className={`tiny ${changeClass(item)}`}>
                  {item.change}
                </span>
              </span>
            </button>{onToggleWatch&&item.mint&&<button type="button" className="r19-watch-star" aria-label={(item.watch?"Remove ":"Add ")+item.symbol+(item.watch?" from watchlist":" to watchlist")} aria-pressed={item.watch} onClick={()=>onToggleWatch(item.mint!)}><svg width="18" height="18" viewBox="0 0 24 24" fill={item.watch?"currentColor":"none"} stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.3-.9Z"/></svg></button>}</div>
          ))}
          {!visible.length && <p className="muted tiny">No matching markets.</p>}
          {onResolve && !visible.length && mintPattern.test(query.trim()) &&
            <button type="button" className="text-button" onClick={() => onResolve(query.trim())}>Verify mint on-chain</button>}
          {lookup && <p className="muted tiny" aria-live="polite">{lookup}</p>}
        </div>
      </div>
    </div>
  );
}
