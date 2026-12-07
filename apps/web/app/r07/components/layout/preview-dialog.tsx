import { useEffect, useRef, useState, type ReactNode } from "react";

export type DialogContent = {
  title: string;
  extra?: ReactNode;
  appearance?: "account" | "signup" | "alpha-review";
  reviewSide?: "long" | "short";
  market?: string;
  description: string;
  rows?: readonly (readonly [string, string])[];
  details?: readonly (readonly [string, string])[];
  detailNote?: string;
  compact?: boolean;
  isTrade?: boolean;
  onConfirm?: () => void;
  confirmLabel?: string;
  actions?: readonly { label: string; disabled?: boolean; icon?: string; note?: string; run: () => void }[];
  network?: string;
  busy?: boolean;
  confirmDisabled?: boolean;
  feedback?: { text: string; tone: "working" | "error" | "success" } | null;
  onSwitchWallet?: () => void;
};

export function PreviewDialog({
  content: incoming,
  onClose,
}: {
  content: DialogContent | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [retained,setRetained]=useState<DialogContent|null>(null);
  const content=incoming??retained;
  const open = incoming !== null;
  const animated=content?.appearance==="signup"||content?.appearance==="alpha-review";
  const direction = content?.isTrade ? (/\bSHORT\b/.test(content.title) ? "short" : "long") : undefined;
  useEffect(() => {
    const dialog = ref.current;
    if(!dialog)return;
    if(incoming){
      setRetained(incoming);
      delete dialog.dataset.closing;
      if(!dialog.open)dialog.showModal();
      return;
    }
    if(!dialog.open){setRetained(null);return;}
    if(!animated||window.matchMedia("(prefers-reduced-motion: reduce)").matches){
      dialog.close();setRetained(null);return;
    }
    dialog.dataset.closing="true";
    const timer=window.setTimeout(()=>{dialog.close();delete dialog.dataset.closing;setRetained(null);},180);
    return()=>window.clearTimeout(timer);
  }, [incoming,animated]);

  return (
    <dialog
      id="dialog"
      className={content?.appearance==="alpha-review" ? "r20-review" : content?.appearance==="signup" ? "editorial-account r18-signup-dialog" : content?.appearance==="account" ? "editorial-account" : content?.actions ? "wallet-chooser" : content?.compact ? "compact-review" : undefined}
      ref={ref}
      data-trade-side={content?.reviewSide??direction}
      aria-labelledby="dialogTitle"
      aria-describedby={content?.appearance==="signup"?undefined:"dialogText"}
      onClose={(event) => { if (!event.currentTarget.open && incoming) onClose(); }}
      onCancel={(event) => { if (content?.busy||animated) event.preventDefault(); if(animated&&!content?.busy&&incoming)onClose(); }}
      onKeyDownCapture={event=>{if(!open){event.preventDefault();event.stopPropagation();}}}
    >
      {direction && <div className="review-market"><span>{content?.market ?? "TROLL / SOL"}</span><span>Devnet</span></div>}
      {(content?.appearance==="account"||content?.appearance==="signup")&&<button type="button" className="account-close" aria-label="Close account" onClick={onClose}>×</button>}
      <h2 id="dialogTitle">{content?.title}</h2>
      <p className="muted" id="dialogText" hidden={content?.appearance==="signup"}>
        {content?.description}
      </p>
      <div
        key={content?.title}
        id="dialogSummary"
        className="dialog-summary"
        hidden={!content?.rows}
      >
        {content?.rows?.map(([label, value]) => (
          <div className="row between" key={label} data-total={label === "Maximum total debit" || undefined}>
            <span>{direction && label === "Margin deposit from wallet" ? "Auto funding from wallet" : label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {content?.extra}
      {content?.details && <details key={`details:${content.title}`} className="review-advanced">
        <summary>Fees &amp; execution details</summary>
        {content.details.map(([label, value]) => <div className="row between" key={label}><span>{label}</span><b>{value}</b></div>)}
        {content.detailNote && <p>{content.detailNote}</p>}
      </details>}
      {content?.actions ? (
        <form key="wallets" method="dialog" className="wallet-options">
          <button className="wallet-close" autoFocus aria-label="Close wallet chooser">×</button>
          {content.actions.map(action => (
            <button type="button" key={action.label} disabled={action.disabled} onClick={action.run}
              aria-label={action.label} aria-describedby={action.note ? `wallet-note-${action.label}` : undefined}
              className={action.icon ? "wallet-option" : "wallet-disconnect"}>
              {action.icon && (
                // The icons are locally bundled from the official adapters.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={action.icon} width={32} height={32} alt="" />
              )}
              {action.label}
              {action.note && <span id={`wallet-note-${action.label}`} className="wallet-option-note">{action.note}</span>}
              {action.icon && <span className="wallet-chevron" aria-hidden="true" />}
            </button>
          ))}
          <div className="wallet-network"><i className="dot" /> {content.network}</div>
        </form>
      ) : content?.onConfirm ? (
        <form key="review" method="dialog" className="stack">
          {content.feedback && <p className="transaction-feedback" data-tone={content.feedback.tone} role="status">{content.feedback.text}</p>}
          <div className="row" style={content.onSwitchWallet ? { flexWrap: "wrap" } : undefined}>
            <button autoFocus disabled={content.busy||!open} type={animated?"button":"submit"} onClick={animated?onClose:undefined}>Cancel</button>
            {content.onSwitchWallet && <button type="button" disabled={content.busy} onClick={(event) => {
              event.preventDefault();
              content.onSwitchWallet?.();
            }}>Switch wallet</button>}
            <button type="button" className="primary" disabled={content.confirmDisabled||!open} onClick={content.onConfirm}>{content.confirmLabel}</button>
          </div>
        </form>
      ) : (content?.appearance==="account"||content?.appearance==="signup") ? null : (
        <form method="dialog">
          <button className="primary">Got it</button>
        </form>
      )}
    </dialog>
  );
}
