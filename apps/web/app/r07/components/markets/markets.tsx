import { DotMatrix } from "../brand/dot-matrix";
import type { Navigate } from "../../navigation";
import { useState, type ReactNode } from "react";
import {
  changeClass,
  matchesMarket,
  type PreviewMarket,
} from "../../preview/fixtures";
import {useStoryReveal} from "../story-reveal";
import { TokenIcon } from "../brand/token-icon";
import "../product-story.css";

export function Markets({
  active,
  navigate,
  markets,
  onTrade,
  liveMarketCap = false,
  extra,
  tableLabel = "Markets",
  referenceMode = false,
}: {
  active: boolean;
  liveMarketCap?: boolean;
  extra?: ReactNode;
  tableLabel?: string;
  referenceMode?: boolean;
  navigate: Navigate;
  markets: readonly PreviewMarket[];
  onTrade: (symbol: PreviewMarket["symbol"]) => void;
}) {
  useStoryReveal("markets",active);
  const [search, setSearch] = useState("");
  const visibleMarkets = markets.filter((market) =>
    matchesMarket(market, search.trim()),
  );
  return (
    <section
      id="markets"
      className={`view wide editorial-page markets-editorial${active ? " show" : ""}`}
    >
      <div className="page-hero" data-story-reveal="">
        <DotMatrix active={active}/>
        <h1>
          Find your <span className="green">next move.</span>
        </h1>
      </div>
      {extra}
      <div className="section-line row between">
        <div>
          <h2>{tableLabel}</h2>
        </div>
        <div className="search market-search">
          <span className="muted">⌕</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            id="marketPageSearch"
            aria-label="Search market list"
            placeholder="Find a memecoin"
          />
        </div>
      </div>
      <div className="panel scroll market-table" data-story-reveal="">
        <table className="table">
          <thead>
            <tr>
              <th>Market</th>
              <th>{liveMarketCap ? "Market cap · USD" : "Mark · SOL"}</th>
              {liveMarketCap && <><th>Price · SOL</th><th title="Provider-reported reference volume">24h volume</th><th title="Reference pool liquidity, not executable depth">Liquidity</th><th>Pool age</th></>}
              <th>24h change</th>
              <th title={referenceMode?"Simulation leverage ceiling, not live market authorization":undefined}>{referenceMode?"Demo leverage":"Max leverage"}</th>
              <th>Market type</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="marketTable">
            {visibleMarkets.map((market) => (
              <tr key={market.mint ?? market.symbol} onClick={() => onTrade(market.mint ?? market.symbol)} style={{cursor:"pointer"}}>
                <td>
                  <button type="button" className="row" aria-label={`Open ${market.symbol} market`} style={{background:"transparent",border:0,padding:0,color:"inherit",cursor:"pointer",textAlign:"left"}} onClick={event=>{event.stopPropagation();onTrade(market.mint ?? market.symbol);}}>
                    <TokenIcon market={market} />
                    <b>{market.symbol} / SOL</b>
                    {market.watchOnly && market.mint && <small className="muted" title={market.mint}>{market.mint.slice(0, 4)}…{market.mint.slice(-4)}</small>}
                  </button>
                </td>
                <td className="mono" title={market.marketCapSource}>{market.price}</td>
                {liveMarketCap && <><td className="mono">{market.unitPrice??"—"}</td><td className="mono">{market.volume24h??"—"}</td><td className="mono">{market.liquidity??"—"}</td><td>{market.poolAge??"—"}</td></>}
                <td className={changeClass(market)}>{market.change}</td>
                <td>{market.max ? `${market.max}×` : "—"}</td>
                <td>{referenceMode?(market.unitPrice==="—"?"Scenario":"Reference"):market.watchOnly ? "Watch only" : "Isolated SOL"}</td>
                <td>
                  <button
                    type="button"
                    className="trade-link"
                    onClick={event => {event.stopPropagation();onTrade(market.mint ?? market.symbol);}}
                  >
                    {market.watchOnly ? "Observe →" : "Trade →"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p id="noMarket" className="muted" hidden={visibleMarkets.length > 0}>
          No markets match your search.
        </p>
      </div>
    </section>
  );
}
