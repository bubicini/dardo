import { fstatSync } from "node:fs";
import { constants } from "node:fs";
import { link, lstat, mkdtemp, open, rm } from "node:fs/promises";
import { join } from "node:path";
import { Keypair } from "@solana/web3.js";
import { check } from "./preflight.mjs";

export async function requireCustodyLock(directory) {
  const entry = await lstat(directory);
  const fd = fstatSync(9);
  check(process.env.DARDO_DEPLOY_LOCK === "1" && entry.isDirectory() && entry.uid === process.getuid()
    && fd.dev === entry.dev && fd.ino === entry.ino && !(entry.mode & 0o077), "Use the SBPFv3 shell entry point with private custody");
}

export function replacementCustody(directory) {
  const path = join(directory, "dardo-sbpfv3-buffer-keypair.json");
  async function read() {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const entry = await file.stat();
      check(entry.isFile() && entry.uid === process.getuid() && (entry.mode & 0o777) === 0o600,
        "Replacement signer is not an owned mode-600 file");
      return { key: Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await file.readFile("utf8")))), path };
    } finally { await file.close(); }
  }

  return async function load(create) {
    try { return await read(); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (!create) return null;
    await requireCustodyLock(directory);
    // Publish the key only after fsync, with exclusive creation by hard link.
    const stage = await mkdtemp(join(directory, ".sbpfv3-"));
    try {
      const temp = join(stage, "signer.json");
      const file = await open(temp, "wx", 0o600);
      try {
        await file.writeFile(JSON.stringify(Array.from(Keypair.generate().secretKey)));
        await file.sync();
      } finally { await file.close(); }
      await link(temp, path);
      const parent = await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try { await parent.sync(); }
      finally { await parent.close(); }
      return await read();
    } finally { await rm(stage, { recursive: true, force: true }); }
  };
}
