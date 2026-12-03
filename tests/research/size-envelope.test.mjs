import assert from "node:assert/strict";
import {test} from "node:test";
import {marginEnvelope} from "../../scripts/gate4d/size-envelope.mjs";

function checkEnvelope(envelope, eq) {
  const x={depth:3_922_524_859n,capital:100_000_000n,budget:10_000_000n,leverage:100n};
  eq(envelope(x).maxMargin,2_000_000n,"empty LP OI bound");
  eq(envelope({...x,depth:x.depth/10n}).maxMargin,980_631n,"90% withdrawal depth bound");
  eq(envelope({...x,spent:9_000_000n}).maxMargin,250_000n,"monotonic spent");
  eq(envelope({...x,reserved:10_000_000n}).maxMargin,0n,"reserved budget exhausted");
  eq(envelope({...x,globalRemaining:40_000n}).maxMargin,10_000n,"minimum margin boundary");
  eq(envelope({...x,globalRemaining:39_999n}).maxMargin,0n,"below minimum");
  eq(envelope({...x,longOI:180_000_000n}).maxMargin,200_000n,"existing gross OI");
  eq(envelope({...x,depth:100_000_000n,capital:1_000_000_000n,longOI:60_000_000n,side:"short"}).minMargin,100_000n,"opposite side restoration minimum");
  eq(envelope({...x,depth:100_000_000n,capital:1_000_000_000n,longOI:60_000_000n}).maxMargin,0n,"existing skew blocks same side");
  eq(envelope({...x,capital:0n}).maxMargin,0n,"no LP");
}

test("size envelope preserves aggregate limits, stress depth and minimum margin",()=>checkEnvelope(marginEnvelope,(a,b,label)=>assert.equal(a,b,label)));
