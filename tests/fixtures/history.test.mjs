import assert from "node:assert/strict";
import { test } from "node:test";
import { closedPositions } from "../../apps/web/app/r07/live/activity.ts";

const entry = (signature, trade) => ({ signature, confirmedAt: 1, label: trade.kind === "open" ? "Open position" : "Close position", trade });
const open = entry("open", {kind:"open", nonce:"0", slot:10, side:"long", margin:"1000000", leverage:2, openFee:"1200"});
const close = entry("close", {kind:"close", nonce:"0", slot:11, pnl:"-798", closeFee:"1200", minPayout:"998002"});

test("closed history uses actual PnL minus both protocol fees, and ROE on collateral", () => {
  const [row] = closedPositions([close, open]);
  assert.equal(row.pnl, -3198n);
  assert.equal(row.roiUnits, -3198n);
  assert.equal(row.size, 2000000n);
  assert.equal(row.side, "long");
});
test("short gain and same-slot pair are supported", () => {
  const [row] = closedPositions([
    entry("close2", {...close.trade, nonce:"1", slot:12, pnl:"5000", minPayout:"1003800"}),
    entry("open2", {...open.trade, nonce:"1", slot:12, side:"short"}),
  ]);
  assert.equal(row.pnl, 2600n);
  assert.equal(row.roiUnits, 2600n);
  assert.equal(row.side, "short");
});
test("unmatched and invalid payout evidence never becomes a fabricated position", () => {
  assert.deepEqual(closedPositions([close]), []);
  assert.deepEqual(closedPositions([open]), []);
  assert.deepEqual(closedPositions([open, entry("invalid", {...close.trade, minPayout:"998003"})]), []);
});
