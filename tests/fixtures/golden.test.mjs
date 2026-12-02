import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { quote } from "../../packages/sdk/quote.ts";

const corpus = JSON.parse(readFileSync(new URL("golden_vectors.json", import.meta.url)));
assert.equal(corpus.schema_version, 1);

for (const { name, input, expected } of corpus.settlement) {
  test(name, () => {
    const { margin, leverage, entry, mark, side, permissionless, terms } = input;
    const run = () => quote({
      margin: BigInt(margin), leverage: BigInt(leverage), entry: BigInt(entry),
      mark: BigInt(mark), side, permissionless,
      terms: Object.fromEntries(Object.entries(terms).map(([key, value]) => [key, BigInt(value)])),
    });
    if (expected.error) {
      assert.throws(run, { message: expected.error });
      return;
    }
    const serialized = Object.fromEntries(Object.entries(run()).map(([key, value]) => [key, String(value)]));
    assert.deepEqual(serialized, expected);
  });
}
