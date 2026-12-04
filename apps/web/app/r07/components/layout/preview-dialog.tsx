import { useEffect, useRef } from "react";

export type DialogContent = {
  title: string;
  compactReview?: boolean;
  description: string;
  rows?: readonly (readonly [string, string])[];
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
  content,
  onClose,
}: {
  content: DialogContent | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = content !== null;
  const advancedLabels = new Set(["Oracle sequence", "Expires at slot", "Review expires at slot", "Review window", "Compute limit", "Minimum shares", "Shares"]);
  const rows = content?.rows ?? [];
  const advanced = content?.compactReview ? rows.filter(([label]) => advancedLabels.has(label)) : [];
  const summary = content?.compactReview ? rows.filter(([label]) => !advancedLabels.has(label)) : rows;
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  return (
    <dialog
      id="dialog"
      className={content?.actions ? "wallet-chooser" : content?.compactReview ? "compact-review" : undefined}
      ref={ref}
      aria-labelledby="dialogTitle"
      aria-describedby="dialogText"
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      onCancel={(event) => { if (content?.busy) event.preventDefault(); }}
    >
      <h2 id="dialogTitle">{content?.title}</h2>
      <p className="muted" id="dialogText">
        {content?.description}
      </p>
      <div
        id="dialogSummary"
        className="dialog-summary"
        hidden={!content?.rows}
      >
        {summary.map(([label, value]) => (
          <div className="row between" key={label}>
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {advanced.length > 0 && <details className="review-advanced">
        <summary>Advanced details</summary>
        {advanced.map(([label, value]) => <div className="row between" key={label}>
          <span className="muted">{label}</span><b>{value}</b>
        </div>)}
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
            <button autoFocus disabled={content.busy}>Cancel</button>
            {content.onSwitchWallet && <button type="button" disabled={content.busy} onClick={(event) => {
              event.preventDefault();
              content.onSwitchWallet?.();
            }}>Switch wallet</button>}
            <button type="button" className="primary" disabled={content.confirmDisabled} onClick={content.onConfirm}>{content.confirmLabel}</button>
          </div>
        </form>
      ) : (
        <form method="dialog">
          <button className="primary">Got it</button>
        </form>
      )}
    </dialog>
  );
}
