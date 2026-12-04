// Gate6C exact accepted production ELF; existing legacy IDL for inventory.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {sha256} from "./gate5e-rehearsal.mjs";
export const HASHES={previous:"af960652306452d1ef2cababa8a34a23b7a7ffaaf7b44c65688988945189418b",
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
