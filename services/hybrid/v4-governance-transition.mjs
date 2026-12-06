// Pure post-governance scope validation: never grants execution or changes limits.
export function assertGovernanceTransitionMarket({mint,pilotMint,policy,prior,receipt,slot}) {
 const req=(x,m)=>{if(!x)throw Error(m)};
 req(prior?.mint===mint&&typeof slot==='bigint'&&slot>0n&&typeof policy?.expiresAtSlot==='bigint'&&typeof policy.evidenceHash==='string','Invalid governance transition market');
 if(mint===pilotMint){
  req(receipt&&typeof receipt.digest==='string'&&/^[a-f0-9]{64}$/.test(receipt.digest)&&receipt.digest!==prior.evidenceHash&&typeof receipt.expiresAtSlot==='string'&&/^[1-9][0-9]{0,19}$/.test(receipt.expiresAtSlot)&&policy.entryAllowed===true&&policy.evidenceHash===receipt.digest&&policy.expiresAtSlot===BigInt(receipt.expiresAtSlot)&&policy.expiresAtSlot>slot+12000n,'Renewed CLAUDIA policy mismatch');
 }else req(policy.evidenceHash===prior.evidenceHash&&policy.expiresAtSlot<=slot&&policy.entryAllowed===false,'Nonpilot must remain expired and fenced');
 return mint===pilotMint;
}
