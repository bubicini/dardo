// Gate6C exact accepted production ELF; existing legacy IDL for inventory.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {sha256} from "./gate5e-rehearsal.mjs";
const walletFirst=process.env.DARDO_WALLET_FIRST_PREFLIGHT==="1";
export const HASHES=walletFirst?{
 previous:"c7eeb44700fc4fc00d54e37a9bba7ef1f7a56ae06cb1c902a34a1e5f880c344b",
 candidate:"7e02d9811a9ff6dc8a1b563359cdcb0269b6c60ded60b711397036c893774234"
}:{previous:"af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b",
 candidate:process.env.DARDO_PILOT_ELF_SHA};
export function artifact(path,version){
 const data=readFileSync(path);
 assert.ok(Object.hasOwn(HASHES,version));
 assert.match(HASHES[version]??"",/^[a-f0-9]{64}$/,"Pilot hash must be supplied by local verification");
 assert.equal(sha256(data),HASHES[version],"Unexpected ELF SHA-256");
 assert.ok(data.length>=64&&data.length<=10*1024*1024-45,"Unexpected ELF size");
 assert.equal(data.subarray(0,6).toString("hex"),"7f454c460201");
 assert.equal(data.readUInt16LE(18),247);
 assert.equal(data.readUInt32LE(48),3);
 return data;
}
