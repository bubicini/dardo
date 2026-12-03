import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { replacementCustody } from "../../services/deploy/sbpfv3-custody.mjs";

test("replacement signer is exclusive, persistent and private across processes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dardo-custody-test-"));
  const path = join(dir, "dardo-sbpfv3-buffer-keypair.json");
  const script = `
    exec 9<"$DARDO_TEST_CUSTODY"
    flock -x -n 9 || exit 10
    export DARDO_DEPLOY_LOCK=1
    exec node --input-type=module -e '
      import { replacementCustody } from "./services/deploy/sbpfv3-custody.mjs";
      const load = replacementCustody(process.env.DARDO_TEST_CUSTODY);
      console.log((await load(true)).key.publicKey.toBase58());
    '
  `;
  const run = () => spawnSync("bash", ["-c", script], { encoding: "utf8",
    env: { ...process.env, DARDO_TEST_CUSTODY: dir } });
  try {
    assert.equal(await replacementCustody(dir)(false), null);
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const second = run();
    assert.equal(second.status, 0, second.stderr);
    assert.equal(first.stdout, second.stdout);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    await rm(path);
    await symlink("/dev/null", path);
    await assert.rejects(replacementCustody(dir)(false), { code: "ELOOP" });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("each SBPFv3 write phase requires the exact confirmation flag", () => {
  for (const phase of ["rotate", "resume", "smoke"]) {
    const result = spawnSync("bash", ["scripts/gate4c-sbpfv3.sh", phase], { encoding: "utf8" });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /pass --confirm/);
  }
});
