import { useEffect, useRef, useState } from "react";
import {
  changeClass,
  matchesMarket,
  type PreviewMarket,
} from "../../preview/fixtures";
import { TokenIcon } from "../brand/token-icon";

export function MarketPicker({
  market,
  markets,
  active,
  onSelect,
}: {
  market: PreviewMarket;
  markets: readonly PreviewMarket[];
  active: boolean;
  onSelect: (symbol: PreviewMarket["symbol"]) => void;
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
            {`${market.name} · isolated`}
          </span>
        </span>
        <span className="chevron" aria-hidden="true">
          ⌄
        </span>
      </button>
      <div
        className="market-menu"
        id="marketMenu"
        role="dialog"
        aria-label="Find a market"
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
              placeholder="Find a market"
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
            <button
              type="button"
              className={`market${market.symbol === item.symbol ? " selected" : ""}`}
              key={item.symbol}
              data-market={item.symbol}
              aria-label={`Select ${item.symbol}`}
              onClick={() => {
                onSelect(item.symbol);
                closeAndReturnFocus();
              }}
            >
              <TokenIcon market={item} />
              <span className="grow">
                <strong>{item.symbol}</strong>{" "}
                <span className="pill">{item.max ? `${item.max}×` : "—"}</span>
                <span className="sub">{item.name}</span>
              </span>
              <span className="price mono">
                {item.price}
                <span className={`tiny ${changeClass(item)}`}>
                  {item.change}
                </span>
              </span>
            </button>
          ))}
          {!visible.length && (
            <p className="muted tiny">No matching markets.</p>
          )}
        </div>
      </div>
    </div>
  );
}
