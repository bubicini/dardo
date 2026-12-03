import { BIN_SHA, IDL_SHA, PROGRAM_ID } from "./manifest.mjs";
import { sha256 } from "./sbpfv3-buffer.mjs";

export const CANDIDATE_SHA = "d6ec0d80f8c154569b2ed821a167af7fa005bf9da4a32a45c1ac0a2a7937b2b9";

export function verifyCandidate(binary, idl) {
  if (binary.length < 64 || binary.readUInt32BE(0) !== 0x7f454c46
      || binary.readUInt16LE(18) !== 0xf7 || binary.readUInt32LE(48) !== 3
      || sha256(binary) === BIN_SHA || sha256(binary) !== CANDIDATE_SHA
      || sha256(idl) !== IDL_SHA || JSON.parse(idl).address !== PROGRAM_ID) {
    throw new Error("Candidate ELF or IDL does not match the review manifest");
  }
}
