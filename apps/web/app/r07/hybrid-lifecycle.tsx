"use client";
import { formatUnits, sol } from "./live/admission";
import type { HybridLifecycleReview, HybridInventory, HybridInventoryRow } from "./hybrid-review-client.mjs";

const money = (v: string) => sol(BigInt(v));
const px = (v: string) => formatUnits(BigInt(v),18) + " SOL";
function Value({name,value}: {name:string;value:string}) { return <div className="row between"><span>{name}</span><b>{value}</b></div>; }
export function HybridOwnerInventory({ inventory, disabled, refresh, choose, compact=false }: {inventory:HybridInventory|null;disabled:boolean;refresh:()=>void;choose:(row:HybridInventoryRow)=>void;compact?:boolean}) {
  if(compact)return <div className="hybrid-inventory-table">{!inventory?<p className="muted tiny">Connect and refresh to load positions.</p>:inventory.rows.length===0?<p className="muted tiny">No positions or orders found.</p>:<table className="table"><thead><tr><th>Side</th><th>Size</th><th>Margin</th><th>Profit cap</th><th>Action</th></tr></thead><tbody>{inventory.rows.map(row=><tr key={row.address}><td><b className={row.side==="long"?"green":"red"}>{row.side.toUpperCase()} · {row.leverage}×</b></td><td>{money(row.notional)}</td><td>{money(row.margin)}</td><td>{money(row.profitCap)}</td><td><button type="button" disabled={disabled||(row.kind!=="order"&&!["Active","Reduce only"].includes(inventory.oracleStatus))} onClick={()=>choose(row)}>{row.kind==="order"?"Cancel":row.kind==="pair"?"Close pair":"Close"}</button></td></tr>)}</tbody></table>}</div>;
  return <details className="hybrid-inventory">
    <summary>Positions &amp; maker orders</summary>
    <button type="button" disabled={disabled} onClick={refresh}>Refresh inventory</button>
    {inventory ? <>
      <p className="detail-note">Verified snapshot · slot {inventory.slot} · {inventory.oracleStatus}. Bounded discovery; may not include every account. Refresh before reviewing.</p>
      {!inventory.rows.length && <p className="muted tiny">No accounts found in this snapshot.</p>}
      {inventory.rows.map(row=><div className="hybrid-leg" key={row.address}>
        <div className="row between"><b className={row.side==="long"?"green":"red"}>{row.side.toUpperCase()} · {row.leverage}×</b><span className="muted tiny">{row.kind==="pair"?"Matched":row.kind==="order"?"Maker order":"Master Vault"}</span></div>
        <Value name="Margin / size" value={money(row.margin)+" / "+money(row.notional)}/>
        <Value name="Gross profit cap" value={money(row.profitCap)}/>
        {row.kind==="order"?<><Value name="Escrow (excl. rent)" value={money(row.escrow)}/><Value name="Limit" value={px(row.limitPrice)}/><Value name="Expiry slot" value={row.expiresAtSlot}/></>:<Value name="Entry" value={px(row.entry)}/>}
        <button type="button" disabled={disabled||(row.kind!=="order"&&!["Active","Reduce only"].includes(inventory.oracleStatus))} onClick={()=>choose(row)}>{row.kind==="order"?"Review cancellation":row.kind==="pair"?"Review close both":"Review close"}</button>
      </div>)}
    </>:<p className="detail-note">Load your verified accounts on demand. No automatic polling.</p>}
  </details>;
}
export function HybridLifecycleDetails({review}: {review:HybridLifecycleReview}) {
  const r=review.review;
  return <>
    <b>{r.action==="place-order"?"Review maker order":r.action==="cancel-order"?"Review cancellation":r.action==="close-pair"?"Review atomic pair close":"Review independent close"}</b>
    <Value name="Position size" value={money(r.notional)}/>
    {r.action==="place-order"||r.action==="cancel-order"?<>
      <Value name="Maker side / leverage" value={r.terms.makerSide.toUpperCase()+" · "+r.terms.makerLeverage+"×"}/>
      <Value name="Maker / taker margin" value={money(r.terms.makerMargin)+" / "+money(r.terms.takerMargin)}/>
      <Value name="Maker / taker gross cap" value={money(r.terms.makerCap)+" / "+money(r.terms.takerCap)}/>
      <Value name="Taker leverage" value={r.terms.takerLeverage+"×"}/>
      <Value name="Limit price" value={px(r.terms.limitPrice)}/>
      <Value name="Expiry slot" value={r.terms.expiresAtSlot}/>
      <Value name="Escrow (excl. rent)" value={money(r.escrow)}/>
      <Value name="Account rent" value={money(r.rent)}/>
      {r.action==="place-order"?<><Value name="Opening fee (in escrow)" value={money(r.openingFee)}/><Value name="Trader rent" value={money(r.traderRent)}/></>:<><Value name="Reviewed refund incl. rent" value={money(r.minimumReviewedRefund)}/><p className="detail-note">Snapshot refund; a later fill may change the remaining escrow. Not an on-chain minimum refund.</p></>}
    </>:<>
      <Value name="Entry / mark" value={px(r.entry)+" / "+px(r.mark)}/>
      {r.action==="close-position"?<>
        <Value name="Margin / leverage" value={money(r.margin)+" / "+r.leverage+"×"}/>
        <Value name="Gross profit cap" value={money(r.profitCap)}/>
        <Value name="PnL before close fee" value={money(r.pnl)}/>
        <Value name="Close fee" value={money(r.closeFee)}/>
        <Value name="Settlement reason" value={r.reason}/>
      </>:<>
        <Value name="Maker / taker PnL" value={money(r.makerPnl)+" / "+money(r.takerPnl)}/>
        <Value name="Maker / taker close fee" value={money(r.makerFee)+" / "+money(r.takerFee)}/>
        <Value name="Maker / taker payout" value={money(r.makerPayout)+" / "+money(r.takerPayout)}/>
        <Value name="Your role" value={r.owner===r.maker?"Maker":"Taker"}/>
      </>}
      <Value name="Your projected payout" value={money(r.payout)}/>
      <Value name="On-chain minimum payout" value={money(r.minPayout)}/>
    </>}
    <Value name="Network fee / max" value={money(review.networkFee)+" / "+money(r.networkFeeBudget)}/>
    <Value name="Maximum wallet debit" value={money(r.maxWalletDebit)}/>
    <details><summary>Account and market</summary><p className="mono">{r.address}</p><p className="mono">{r.market}</p></details>
    <p className="detail-note">Review these exact terms before authorizing the wallet signature.</p>
  </>;
}
