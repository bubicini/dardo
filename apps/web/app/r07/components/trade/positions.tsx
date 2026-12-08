import { useState, type ReactNode } from "react";

const tabs = ["positions", "history", "activity", "orders"] as const;

export function Positions({ live }: {
  live?: {
    rows: { id: string; market: string; side: string; size: string; entry: string; pnl: string; pnlDisplay?: {tone:"positive"|"negative"|"flat";percentage:string};
      disabled: boolean; reason?: string; close: () => void; actionLabel?:string; margin?:string; entries?:number; reduce?:()=>void }[];
    empty: string;
    history?: ReactNode;
    latestReceipt?: ReactNode;
    stale?: boolean;
    orders?:ReactNode;
    tools?:ReactNode;
  };
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>("positions");
  const rows = tab === "positions" ? live?.rows ?? [] : [];
  return (
    <section className={live ? "panel live-positions" : "panel"}>
      <div className="section-head row between">
        <div className="tabs" id="positionTabs">
          {(live ? (live.orders ? ["positions","orders","history"] as const : tabs.slice(0,2)) : tabs.slice(0,3)).map((id) => (
            <button
              key={id}
              className={id === tab ? "active" : undefined}
              aria-pressed={id === tab}
              data-pos={id}
              onClick={() => setTab(id)}
            >
              {id[0].toUpperCase() + id.slice(1)}
              {id === "positions" && (
                <>
                  {" "}
                  <span className="muted">{live ? live.rows.length || "" : 0}</span>
                </>
              )}
            </button>
          ))}
        </div>
        <div className="position-tools">
          {tab === "positions" && live?.stale && rows.length > 0 && <span className="position-snapshot-label">Last verified</span>}
          {live?.latestReceipt}
          {live?.tools}
        </div>
      </div>
      {(tab === "positions" || !live) && <div className="scroll">
        <table className="table" role="table">
          <thead>
            <tr>
              <th>Market</th>
              <th>Side</th>
              <th>Size</th>
              <th>{live ? "Entry value" : "Entry"}</th>
              <th>Unrealized PnL</th>
              <th>Action</th>
            </tr>
          </thead>
          {rows.length > 0 && (
            <tbody>
              {rows.map(row => (
                <tr key={row.id} role="row">
                  <td role="cell"><span className="position-caption" aria-hidden="true">Market</span>{row.market}</td>
                  <td role="cell" data-side={row.side}><span className="position-caption" aria-hidden="true">Side</span>{row.side}</td>
                  <td role="cell"><span className="position-caption" aria-hidden="true">Size</span>{row.size}{row.margin&&<small className="r29-position-sub">Margin {row.margin}{row.entries&&row.entries>1?` · ${row.entries} entries`:""}</small>}</td>
                  <td role="cell"><span className="position-caption" aria-hidden="true">Entry</span>{row.entry}{row.entries&&row.entries>1?<small className="r29-position-sub">Average entry</small>:null}</td>
                  <td role="cell"><span className="position-caption" aria-hidden="true">Unrealized PnL</span><span className={row.pnlDisplay?"r24-pnl":undefined} data-tone={row.pnlDisplay?.tone}>{row.pnl}{row.pnlDisplay&&<small title="Estimated net PnL as a percentage of isolated margin, including fees">{row.pnlDisplay.percentage}</small>}</span></td>
                  <td role="cell"><div className="r30-position-actions">{row.reduce&&<button type="button" disabled={row.disabled} onClick={row.reduce}>Reduce</button>}<button disabled={row.disabled} title={row.reason} onClick={row.close}>{row.actionLabel??"Review close"}</button></div></td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>}
      {tab === "orders" && live?.orders ? live.orders : tab === "history" && live?.history ? live.history : rows.length === 0 && <div className="empty" id="positionEmpty">
        {live ? (tab === "positions" ? <b className="r10-position-empty">{live.empty}</b> :
          <b>No confirmed transactions saved on this device</b>) : <>
        <b>{tab === "positions" ? "No open positions" : `No ${tab} yet`}</b>
        {tab === "positions"
          ? "Your confirmed positions will appear here."
          : "Confirmed transactions will appear here."}
        </>}
      </div>}
    </section>
  );
}
