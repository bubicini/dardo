import { DotMatrix } from "../brand/dot-matrix";
import type { Navigate } from "../../navigation";
import { useState, type ReactNode } from "react";
import {
  changeClass,
  matchesMarket,
  type PreviewMarket,
} from "../../preview/fixtures";
import { TokenIcon } from "../brand/token-icon";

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
  const [search, setSearch] = useState("");
  const visibleMarkets = markets.filter((market) =>
    matchesMarket(market, search.trim()),
  );
  return (
    <section
      id="markets"
      className={`view wide editorial-page${active ? " show" : ""}`}
    >
      <div className="page-hero">
        <DotMatrix active={active} />
        <div className="eyebrow">DISCOVER</div>
        <h1>
          Discover the <span className="green">long tail.</span>
        </h1>
        <p>{referenceMode?"Explore trending markets and try up to 100× with virtual SOL.":"Browse SOL-denominated markets and compare their reference data. Discovery alone does not authorize execution."}</p>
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
            placeholder="Search markets"
          />
        </div>
      </div>
      <div className="panel scroll market-table">
        <table className="table">
          <thead>
            <tr>
              <th>Market</th>
              <th>{liveMarketCap ? "Market cap · USD" : "Mark · SOL"}</th>
              {liveMarketCap && <><th>Price · SOL</th><th>24h volume</th><th>Liquidity</th><th>Pool age</th></>}
              <th>24h change</th>
              <th>Max leverage</th>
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
                <td className="mono">{market.price}</td>
                {liveMarketCap && <><td className="mono">{market.unitPrice??"—"}</td><td className="mono">{market.volume24h??"—"}</td><td className="mono">{market.liquidity??"—"}</td><td>{market.poolAge??"—"}</td></>}
                <td className={changeClass(market)}>{market.change}</td>
                <td>{market.max ? `${market.max}×` : "—"}</td>
                <td>{referenceMode?(market.unitPrice==="—"?"Saved scenario":"Simulation"):market.watchOnly ? "Watch only" : "Isolated SOL"}</td>
                <td>
                  <button
                    type="button"
                    className="trade-link"
                    onClick={event => {event.stopPropagation();onTrade(market.mint ?? market.symbol);}}
                  >
                    {referenceMode?"Simulate →":market.watchOnly ? "Observe →" : "Trade →"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {liveMarketCap && <p className="muted tiny market-data-note">{referenceMode?"GeckoTerminal references, not executable quotes. — Unavailable or saved scenario. Not official Pump.fun ranking.":"~ Indexed volume is partial. — Data not verified or unavailable."}</p>}
        <p id="noMarket" className="muted" hidden={visibleMarkets.length > 0}>
          No markets match your search.
        </p>
      </div>
      <div className="page-note">
        <div>
          <span className="index">MARKET ADMISSION</span>
          <h3>Liquidity comes first.</h3>
          <p>{referenceMode?"Reported pool liquidity is not executable depth or live admission.":"Market observation is separate from execution admission. Price integrity, market risk and funded capacity determine live eligibility."}</p>
        </div>
        <button
          data-go="risk"
          onClick={() => navigate("risk")}
          className="text-button"
        >
          See admission rules →
        </button>
      </div>
    </section>
  );
}
