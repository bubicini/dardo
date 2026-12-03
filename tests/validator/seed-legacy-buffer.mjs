import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Keypair, PublicKey } from "@solana/web3.js";
import { BIN_SHA } from "../../services/deploy/manifest.mjs";
import { sha256 } from "../../services/deploy/sbpfv3-buffer.mjs";
import { LOADER } from "../../services/deploy/upload-plan.mjs";

const [path, authority] = process.argv.slice(2);
const legacy = gunzipSync(readFileSync("tests/fixtures/gate4c-legacy.elf.gz"));
if (sha256(legacy) !== BIN_SHA || legacy.readUInt32LE(48) !== 0) throw new Error("Unexpected legacy fixture");
const header = Buffer.alloc(37);
header.writeUInt32LE(1);
header[4] = 1;
new PublicKey(authority).toBuffer().copy(header, 5);
const publicKey = Keypair.generate().publicKey.toBase58();
writeFileSync(path, JSON.stringify({ pubkey: publicKey, account: {
  // Cover rent under both the fast and default configurations of local Agave.
  lamports: 6_000_000_000,
  data: [Buffer.concat([header, legacy]).toString("base64"), "base64"],
  owner: LOADER.toBase58(), executable: false, rentEpoch: 0,
} }), { mode: 0o600 });
console.log(publicKey);
