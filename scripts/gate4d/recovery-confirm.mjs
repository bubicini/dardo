// Recovery-only transport. A replacement is allowed only after finalized expiry
// and a second history lookup; re-broadcasts always use identical signed bytes.
export async function confirmRecoveryPrice({
  signature, lastValidBlockHeight, readStatus, readHeight, broadcast, sleep,
  now = Date.now, maxMs = 180_000, resendUntil, report = () => {},
}) {
  const deadline = now() + maxMs;
  let sends = 0, nextSend = 0;
  const resolved = status => {
    if (!status || !["confirmed","finalized"].includes(status.confirmationStatus)) return null;
    if (status.err) throw new Error("Recovery price rejected by Devnet");
    if (!Number.isSafeInteger(status.slot)) throw new Error("Invalid recovery confirmation slot");
    return { kind: "confirmed", slot: status.slot, signature };
  };
  while (now() < deadline) {
    let status, height;
    try { status = await readStatus(signature); }
    catch { report("status-read-retry"); await sleep(500); continue; }
    const result = resolved(status);
    if (result) return result;
    try { height = await readHeight(); }
    catch { report("height-read-retry"); await sleep(500); continue; }
    if (!Number.isSafeInteger(height)) throw new Error("Invalid finalized height");
    if (height > lastValidBlockHeight) {
      // Even a processed signature must reconcile, not be treated as absent.
      let finalStatus;
      try { finalStatus = await readStatus(signature); }
      catch { await sleep(500); continue; }
      const finalResult = resolved(finalStatus);
      if (finalResult) return finalResult;
      if (!status && !finalStatus) return { kind: "expired", signature };
      await sleep(500); continue;
    }
    if (!status && sends < 3 && now() >= nextSend && now() <= resendUntil) {
      sends++;
      nextSend = now() + 1000;
      let returned;
      try { returned = await broadcast(); }
      catch { report("broadcast-uncertain"); }
      if (returned !== undefined && returned !== signature) throw new Error("Unexpected recovery RPC signature");
      report("same-signature-send-" + sends);
    }
    await sleep(500);
  }
  throw new Error("Recovery price confirmation unresolved; inspect before resuming");
}
