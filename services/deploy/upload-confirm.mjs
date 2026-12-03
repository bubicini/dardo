export const MAX_WRITE_ATTEMPTS = 3;
export const WRITE_GROUP_SIZE = 12;
export const PRIORITY_MICROLAMPORTS = 100_000;

// Retry only after finalized height passes the original validity window.
// Unknown confirmation is not equivalent to expiration or rejection.
export async function awaitExpiry({ readHeight, lastValidBlockHeight, sleep, now = Date.now, maxMs = 180_000 }) {
  const deadline = now() + maxMs;
  while (now() < deadline) {
    const height = await readHeight();
    if (!Number.isSafeInteger(height)) throw new Error("Invalid finalized block height");
    if (height > lastValidBlockHeight) return;
    await sleep(2_000);
  }
  throw new Error("Blockhash validity unresolved. Run gate4c status");
}

export async function awaitBatch({ readStatuses, readHeight, lastValidBlockHeight, count, sleep, now = Date.now, maxMs = 180_000, onPending = () => {} }) {
  const deadline = now() + maxMs;
  let nextLog = now();
  while (now() < deadline) {
    const statuses = await readStatuses();
    if (!Array.isArray(statuses) || statuses.length !== count) throw new Error("Invalid signature status response");
    if (statuses.some(s => s?.err)) throw new Error("Buffer write rejected. Run gate4c status");
    const confirmed = statuses.filter(s => ["confirmed", "finalized"].includes(s?.confirmationStatus));
    if (confirmed.length === count) {
      const minContextSlot = Math.max(...confirmed.map(s => s.slot));
      if (!Number.isSafeInteger(minContextSlot)) throw new Error("Invalid confirmation slot");
      return { commitment: "confirmed", minContextSlot };
    }
    const height = await readHeight();
    if (!Number.isSafeInteger(height)) throw new Error("Invalid finalized block height");
    if (height > lastValidBlockHeight) return { commitment: "finalized" };
    if (now() >= nextLog) {
      onPending({ confirmed: confirmed.length, submitted: count, finalizedHeight: height, lastValidBlockHeight });
      nextLog = now() + 10_000;
    }
    await sleep(2_000);
  }
  throw new Error("Buffer confirmation unresolved. Run gate4c status");
}

export function remainingGroup(group, current) {
  return group.filter(({offset, bytes}) => !bytes.equals(current.subarray(offset, offset + bytes.length)));
}
