// Offline, read-only acceptance helpers. No RPC, storage or execution access.
import { isDeepStrictEqual } from 'node:util';
const sig = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const address = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
function validRange(range) {
  return range && typeof range.pool === 'string' && address.test(range.pool) &&
    Number.isSafeInteger(range.fromSlot) && range.fromSlot > 0 &&
    Number.isSafeInteger(range.toSlot) && range.toSlot >= range.fromSlot &&
    range.toSlot - range.fromSlot <= 10000;
}
export function groupedHistoryParams(range, paginationToken = null, limit = 100) {
  if (!validRange(range) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
      (paginationToken !== null && (typeof paginationToken !== 'string' || !/^\d{1,16}:\d{1,8}$/.test(paginationToken)))) throw Error('invalid-history-benchmark-scope');
  return [range.pool, { commitment:'finalized', minContextSlot:range.toSlot, transactionDetails:'full', encoding:'json', maxSupportedTransactionVersion:1,
    sortOrder:'desc', limit, filters:{status:'any',tokenAccounts:'none',slot:{gte:range.fromSlot,lte:range.toSlot}}, ...(paginationToken ? {paginationToken} : {}) }];
}
function normalize(run, range) {
  if (!run || !isDeepStrictEqual(run.range,range) || run.complete !== true || !Array.isArray(run.rows) ||
      run.rows.length === 0 || run.rows.length > 1000 || !Array.isArray(run.events) || !Array.isArray(run.audit) || !Array.isArray(run.candles)) throw Error('incomplete-history-comparison');
  const signatures = new Set(), positions = new Set();
  const rows = run.rows.map(row=>{
    if (!row || typeof row.signature !== 'string' || !sig.test(row.signature) || signatures.has(row.signature) ||
        !Number.isSafeInteger(row.slot) || row.slot < range.fromSlot || row.slot > range.toSlot ||
        !Number.isSafeInteger(row.order) || row.order < 0 || row.order >= 25000 || positions.has(`${row.slot}:${row.order}`) ||
        !Object.hasOwn(row,'err') || !(row.blockTime === null || Number.isSafeInteger(row.blockTime))) throw Error('invalid-history-comparison-row');
    signatures.add(row.signature);positions.add(`${row.slot}:${row.order}`);
    const receipt = row.receipt;
    if (row.err === null && (!receipt || receipt.slot !== row.slot || receipt.blockTime !== row.blockTime || receipt.meta?.err !== null ||
        receipt.transaction?.signatures?.[0] !== row.signature || !receipt.transaction?.message || !Object.hasOwn(receipt,'version'))) throw Error('missing-comparison-receipt');
    return {signature:row.signature,slot:row.slot,order:row.order,err:row.err,blockTime:row.blockTime,
      receipt:row.err === null ? {slot:receipt.slot,blockTime:receipt.blockTime,version:receipt.version,transaction:receipt.transaction,meta:receipt.meta} : null};
  }).sort((a,b)=>a.slot-b.slot||a.order-b.order);
  return {rows,events:run.events,audit:run.audit,candles:run.candles};
}
export function compareHistoryRuns(range, reference, candidate) {
  if (!validRange(range)) throw Error('invalid-history-benchmark-scope');
  const a=normalize(reference,range),b=normalize(candidate,range);
  const differences=['rows','events','audit','candles'].filter(key=>!isDeepStrictEqual(a[key],b[key]));
  return {equal:differences.length===0,differences,referenceRows:a.rows.length,candidateRows:b.rows.length,executionAuthorized:false};
}
