import type { ComponentProps, ReactNode } from "react";
import { changeClass } from "../../preview/fixtures";
import { Chart } from "./chart";
import { MarketPicker } from "./market-picker";
import { Positions } from "./positions";
import { Ticket } from "./ticket";

export function Trade({
  active,
  usdMarketCap=false,
  simulation=false,
  simulatedCap,
  marketStats,
  picker,
  chart,
  ticket,
  openInterest,
  health,
  positions,
  nativeChart,
  watchOnly,
  hybridMode,
  hybridTicket,
}: {
  active: boolean;
  usdMarketCap?:boolean;
  simulation?:boolean;
  simulatedCap?:string;
  marketStats?:{price:string;age:string;volume:string;volumePartial:boolean;liquidity:string};
  picker: ComponentProps<typeof MarketPicker>;
  chart: ComponentProps<typeof Chart>;
  ticket: ComponentProps<typeof Ticket>;
  openInterest: string;
  health: string;
  positions?: ComponentProps<typeof Positions>;
  nativeChart?: ReactNode;
  watchOnly?: boolean;
  hybridMode?: boolean;
  hybridTicket?: ReactNode;
}) {
  const { market } = picker;
  return (
    <section id="trade" className={`view${active ? " show" : ""}`}>
      <div className={`workspace${watchOnly ? " workspace-watch" : ""}`}>
        <div className="center">
          <section className="panel">
            <div className="market-header">
              <MarketPicker {...picker} />
              <div className={"stats"+(marketStats?" live-market-stats":"")}>
                <div className="stat mark" title={simulation?"Estimated simulated capitalization at the current scenario mark; Markets shows provider spot reference":undefined}>
                  <div className="label">{marketStats?(simulation?"Est. MCap":"Market cap"):usdMarketCap?"Market cap · USD":"Mark price · SOL"}</div>
                  <b className="mono" id="markPrice">
                    {simulation&&simulatedCap!==undefined?simulatedCap:marketStats&&!usdMarketCap?"—":market.price}
                  </b>
                </div>
                {marketStats&&<>
                  <div className="stat" title={simulation?"Scenario execution mark, not live market price":undefined}><div className="label">{simulation?"Mark · SOL":"Price · SOL"}</div><b id={simulation?"simMarkPrice":undefined}>{marketStats.price}</b></div>
                  <div className="stat" title={simulation?"Provider-reported pool creation age":"Age since verified pool migration"}><div className="label">Pool age</div><b>{marketStats.age}</b></div>
                  <div className="stat" title={simulation?"Provider-reported 24h volume":marketStats.volumePartial?"Indexed 24h trades only, incomplete coverage; USD converted at current SOL/USD when available":"Verified 24h SOL volume; USD converted at current SOL/USD when available"}><div className="label">24h volume</div><b>{marketStats.volume}</b></div>
                  <div className="stat" title={simulation?"Provider-reported liquidity, not executable depth":"Pool reserves valued at the reference price, not executable depth"}><div className="label">Liquidity</div><b>{marketStats.liquidity}</b></div>
                </>}
                {!marketStats && market.change !== "—" && <div className="stat">
                  <div className="label">24h change</div>
                  <b className={changeClass(market)} id="change">
                    {market.change}
                  </b>
                </div>}
                <div className="stat">
                  <div className="label">Open interest</div>
                  <b>{openInterest}</b>
                </div>
                <div className="stat">
                  <div className="label" title={simulation?"Simulation leverage ceiling, not live market authorization":undefined}>{simulation?"Demo leverage":"Max leverage"}</div>
                  <b id="maxLev">{market.max ? `${market.max}×` : "—"}</b>
                </div>
              </div>
              {!simulation&&<span className="market-health" data-health={watchOnly || health === "Active" || health === "Simulation" || health === "Private review" ? "active" : /^stale|warmup|reduce only|reading/i.test(health) ? "warning" : "error"}>
                <i className="dot" /> {health}
              </span>}
            </div>
            {nativeChart ?? <Chart {...chart} />}
          </section>
          {hybridMode ? <div id="hybrid-positions-host" className="hybrid-positions-host"/> : !watchOnly && <div data-story-reveal={simulation?"":undefined}><Positions {...positions} /></div>}
        </div>
        {hybridMode ? hybridTicket : !watchOnly && <Ticket {...ticket} />}
      </div>
    </section>
  );
}
