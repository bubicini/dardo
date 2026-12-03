import { useEffect, useRef } from "react";

export type DialogContent = {
  title: string;
  description: string;
  rows?: readonly (readonly [string, string])[];
  onConfirm?: () => void;
  confirmLabel?: string;
  actions?: readonly { label: string; disabled?: boolean; run: () => void }[];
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
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  return (
    <dialog
      id="dialog"
      ref={ref}
      aria-labelledby="dialogTitle"
      aria-describedby="dialogText"
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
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
        {content?.rows?.map(([label, value]) => (
          <div className="row between" key={label}>
            <span>{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {content?.actions ? (
        <form key="wallets" method="dialog" className="stack">
          {content.actions.map(action => (
            <button type="button" key={action.label} disabled={action.disabled} onClick={action.run}>
              {action.label}
            </button>
          ))}
          <button autoFocus>Cancel</button>
        </form>
      ) : content?.onConfirm ? (
        <form key="review" method="dialog" className="row" style={content.onSwitchWallet ? { flexWrap: "wrap" } : undefined}>
          <button autoFocus>Cancel</button>
          {content.onSwitchWallet && <button type="button" onClick={(event) => {
            event.preventDefault();
            content.onSwitchWallet?.();
          }}>Switch wallet</button>}
          <button type="button" className="primary" onClick={content.onConfirm}>{content.confirmLabel}</button>
        </form>
      ) : (
        <form method="dialog">
          <button className="primary">Got it</button>
        </form>
      )}
    </dialog>
  );
}
