import { useEffect, useState } from "react";
import { amount, formatUnits, poolLocked, sol } from "./admission";
import type { TerminalState } from "./state";
import type { Action } from "./transaction";

type Controls = {
  state: TerminalState | null;
  disabled: boolean;
  review: (action: Action) => void;
  receipt?: string | null;
};

export function MarginControls({ state, disabled, review, receipt }: Controls) {
  const [input, setInput] = useState("");
  useEffect(() => { if (receipt) setInput(""); }, [receipt]);
  const lamports = amount(input, "sol");
  const walletSol = state?.walletSol;
  const session = state?.session;
  const free = state?.margin?.free ?? 0n;
  return (<>
    {free > 0n && <div className="account-tools">
      <div className="row between tiny muted"><span>Trading balance</span><b>{sol(free)}</b></div>
      <button type="button" disabled={disabled || !walletSol} onClick={() => review({ kind: "withdrawMargin", amount: free })}>Withdraw to wallet</button>
    </div>}
    <details className="account-tools">
      <summary>Manage margin</summary>
      <div className="stack">
        <div className="row between"><span>Wallet SOL</span><b>{walletSol == null ? "—" : sol(walletSol)}</b></div>
        <div className="row between"><span>Locked margin</span><b>{state?.margin ? sol(state.margin.locked) : "—"}</b></div>
        {state?.margin ? <>
          <label htmlFor="custodyAmount">Margin amount in SOL</label>
          <input id="custodyAmount" inputMode="decimal" placeholder="0.00" value={input}
            onChange={event => setInput(event.target.value)} />
          <div className="row">
            <button disabled={disabled || !lamports || walletSol == null || lamports >= walletSol}
              onClick={() => review({ kind: "depositMargin", amount: lamports })}>Deposit margin</button>
            <button disabled={disabled || !lamports || lamports > state.margin.free || !walletSol}
              onClick={() => review({ kind: "withdrawMargin", amount: lamports })}>Withdraw margin</button>
          </div>
        </> : <button disabled={disabled || !walletSol}
          onClick={() => review({ kind: "initializeMargin" })}>Initialize margin</button>}
        {session && <div className="stack">
          <span>Delegate <b className="mono break">{session.delegate}</b></span>
          <span>Generation {String(session.generation)} · expires at slot {String(session.expires)}</span>
          <button disabled={disabled || !session.active || !walletSol}
            onClick={() => review({ kind: "revoke" })}>Revoke session</button>
        </div>}
      </div>
    </details>
  </>);
}

export function LpControls({ state, disabled, review, receipt }: Controls) {
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [input, setInput] = useState("");
  const [percent, setPercent] = useState<number | null>(null);
  useEffect(() => { if (receipt) { setInput(""); setPercent(null); } }, [receipt]);
  const walletSol = state?.walletSol;
  const blocked = disabled || !state || poolLocked(state);
  const ownerShares = state?.lpShares ?? 0n;
  const totalShares = state?.shares ?? 0n;
  const capital = state?.capital ?? 0n;
  const value = totalShares > 0n ? ownerShares * capital / totalShares : 0n;
  const lamports = amount(input, "sol");
  const shares = mode !== "withdraw" || !capital || !totalShares || !ownerShares ? 0n :
    percent !== null ? ownerShares * BigInt(percent) / 100n :
    lamports <= 0n || lamports > value ? 0n :
    lamports === value ? ownerShares : lamports * totalShares / capital;
  const payout = totalShares > 0n ? shares * capital / totalShares : 0n;
  const shown = mode === "withdraw" && percent !== null ? formatUnits(payout, 9) : input;
  const canWithdraw = !blocked && Boolean(walletSol) && shares > 0n && shares <= ownerShares && payout > 0n;
  const canDeposit = !blocked && lamports > 0n && walletSol != null && lamports < walletSol;
  function changeMode(next: "deposit" | "withdraw") {
    setMode(next); setInput(""); setPercent(null);
  }
  return (
    <div className="stack lp-compact">
      <div className="row between"><span>Your liquidity</span><b>{state?.lpShares == null ? "—" : sol(value)}</b></div>
      <div className="lp-mode" role="group" aria-label="Liquidity action">
        <button type="button" aria-pressed={mode === "deposit"} onClick={() => changeMode("deposit")}>Deposit</button>
        <button type="button" aria-pressed={mode === "withdraw"} onClick={() => changeMode("withdraw")}>Withdraw</button>
      </div>
      <label htmlFor={mode === "deposit" ? "depositLp" : "withdrawLp"}>{mode === "deposit" ? "Deposit amount" : "Withdraw amount"}</label>
      <div className="lp-amount">
        <input id={mode === "deposit" ? "depositLp" : "withdrawLp"} inputMode="decimal"
          aria-label={mode === "deposit" ? "Deposit amount in SOL" : "Withdraw amount in SOL"}
          placeholder="0.00" value={shown} onChange={event => { setPercent(null); setInput(event.target.value); }} />
        <span aria-hidden="true">SOL</span>
      </div>
      {mode === "withdraw" && <>
        <div className="row lp-presets" role="group" aria-label="Withdrawal percentage">
          {[25, 50, 75, 100].map(p => <button key={p} type="button" disabled={blocked || value === 0n}
            aria-pressed={percent === p} onClick={() => { setPercent(p); setInput(""); }}>{p === 100 ? "MAX" : p + "%"}</button>)}
        </div>
        <div className="row between tiny muted"><span>Estimated withdrawal</span><span>{sol(payout)}</span></div>
      </>}
      <button className="primary" disabled={mode === "deposit" ? !canDeposit : !canWithdraw}
        onClick={() => review(mode === "deposit" ? { kind: "depositLp", amount: lamports } : { kind: "withdrawLp", amount: shares })}>
        {mode === "deposit" ? "Deposit liquidity" : "Withdraw liquidity"}
      </button>
    </div>
  );
}
