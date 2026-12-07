// Only read receipts ahead in a bounded page. Preserve input order and fail
// before yielding a failed batch. The consumer retains all decoding and writes.
export async function* receiptPrefetch(rows, read, width = 1) {
  if (!Array.isArray(rows) || rows.length > 12 || typeof read !== 'function' ||
      !Number.isSafeInteger(width) || width < 1 || width > 4) throw Error('invalid-receipt-prefetch');
  for (let offset = 0; offset < rows.length; offset += width) {
    const batch = rows.slice(offset, offset + width);
    const settled = await Promise.allSettled(batch.map(row => Promise.resolve().then(() => row.err ? null : read(row))));
    for (const result of settled) if (result.status === 'rejected') throw result.reason;
    for (let i = 0; i < batch.length; i++) yield [batch[i], settled[i].value];
  }
}
