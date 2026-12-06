// H6.5 candidate only. Exact H6.3 policy extension wire format.
// Caller must validate owner, canonical PDA, prefix and deployment separately.
export const RISK_V2_IDL_SHA="4ccb95c087508c7a4b3ec8ba15ba248c3ba28e4994f141d2ff2d4af37ff2f176";
export const RISK_V2_ELF_SHA="af030397765ebdd0947cab508d920742ac53864267abf1f85266842b03a4f5c3";
// R1 owner-verified artifact pins. Wire layout is unchanged.
export const RELEASE_SCALING_ELF_SHA="6a31c5c3b6abebfd69e2c29a0dfcbf0c824290dfc1fb56a47d2b3fe0ec00660d";
export const RELEASE_SCALING_IDL_SHA="ee950c20fad233166242808f48e6c4b172addab64b291d1b33211d433ab45230";
// R3B owner-verified artifact pins. Distinct single-source authorization tag.
export const SINGLE_SOURCE_ELF_SHA="808f63284e3211661c1553b917505913131685ec4a0cff68fcbe18ac8eba236c";
export const SINGLE_SOURCE_IDL_SHA="c4eef8fad5f5eeff97ffad85c111740fde70f22740d607ba689a465949530a1d";
export function decodeSingleSourceTail(data:Uint8Array,limits:{maxPositionNotional:bigint;maxGrossOi:bigint},slot:bigint){
 const decoded=decodeTail(data,limits,slot,"DARDOS1!");
 return Object.freeze({...decoded,sourcePolicy:"single" as const});
}
export function decodeRiskV2Tail(data:Uint8Array,limits:{maxPositionNotional:bigint;maxGrossOi:bigint},slot:bigint){
 return decodeTail(data,limits,slot,"DARDOV2!");
}
function decodeTail(data:Uint8Array,limits:{maxPositionNotional:bigint;maxGrossOi:bigint},slot:bigint,magic:string){
 if(data.byteLength!==166||typeof slot!=="bigint"||slot<0n)throw Error("Invalid V2 policy length/slot");
 const tail=Buffer.from(data.subarray(102));
 if(tail.subarray(0,8).toString("ascii")!==magic)throw Error("Invalid V2 policy magic");
 const evidenceHash=tail.subarray(8,40).toString("hex"),stressPositionNotional=tail.readBigUInt64LE(40),stressGrossOi=tail.readBigUInt64LE(48),expiresAtSlot=tail.readBigUInt64LE(56);
 if(/^0+$/.test(evidenceHash)||stressPositionNotional===0n||stressPositionNotional>limits.maxPositionNotional||stressPositionNotional>stressGrossOi||stressGrossOi>limits.maxGrossOi||expiresAtSlot===0n)throw Error("Invalid V2 policy evidence");
 return Object.freeze({version:2 as const,evidenceHash,stressPositionNotional,stressGrossOi,expiresAtSlot,entryAllowed:expiresAtSlot>slot&&expiresAtSlot-slot<=1000000n});
}

// R3G owner-verified multivenue artifact; same ABI, distinct executable identity.
export const MULTIVENUE_ELF_SHA="dcba47ae3debd45d8506071cf572b905ff1266ce50eaebffb9c7c86b4bfd27ee";
export const MULTIVENUE_IDL_SHA="c4eef8fad5f5eeff97ffad85c111740fde70f22740d607ba689a465949530a1d";
