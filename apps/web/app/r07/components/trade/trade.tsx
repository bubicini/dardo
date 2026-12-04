import type { ComponentProps } from "react";
import { changeClass } from "../../preview/fixtures";
import { Chart } from "./chart";
import { MarketPicker } from "./market-picker";
import { Positions } from "./positions";
import { Ticket } from "./ticket";

export function Trade({
  active,
  picker,
  chart,
  ticket,
  openInterest,
  health,
  positions,
}: {
  active: boolean;
  picker: ComponentProps<typeof MarketPicker>;
  chart: ComponentProps<typeof Chart>;
  ticket: ComponentProps<typeof Ticket>;
  openInterest: string;
  health: string;
  positions?: ComponentProps<typeof Positions>;
}) {
  const { market } = picker;
  return (
    <section id="trade" className={`view${active ? " show" : ""}`}>
      <div className="workspace">
        <div className="center">
          <section className="panel">
            <div className="market-header">
              <MarketPicker {...picker} />
              <div className="stats">
                <div className="stat mark">
                  <div className="label">Mark price · SOL</div>
                  <b className="mono" id="markPrice">
                    {market.price}
                  </b>
                </div>
                {market.change !== "—" && <div className="stat">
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
                  <div className="label">Max leverage</div>
                  <b id="maxLev">{market.max ? `${market.max}×` : "—"}</b>
                </div>
              </div>
              <span className="market-health" data-health={health === "Active" ? "active" : /^stale|warmup|reduce only|reading/i.test(health) ? "warning" : "error"}>
                <i className="dot" /> {health}
              </span>
            </div>
            <Chart {...chart} />
          </section>
          <Positions {...positions} />
        </div>
        <Ticket {...ticket} />
      </div>
    </section>
  );
}
