// Compare canonical legacy message bytes. Only the pre-reviewed ComputeBudget
// price field may decrease in explicit V4 execution; no added/reordered ix,
// key, blockhash, CU limit, payer, or financial instruction can differ.
function priceOffset(message,maxPrice){
 let i=3;
 function read(){if(i>=message.length)throw Error("Truncated message");return message[i++];}
 function compact(){let n=0;for(let k=0;k<3;k++){const x=read();n+=(x&127)*2**(7*k);if(!(x&128)){if(k&&x===0||n>65535)throw Error("Noncanonical length");return n;}}throw Error("Invalid length");}
 function skip(n){i+=n;if(i>message.length)throw Error("Truncated message");}
 if(message[0]!==1||message.length<3)throw Error("Legacy one-signer required");
 const keys=compact();skip(keys*32+32);
 if(compact()<3)throw Error("Missing instructions");
 const program=read();if(program>=keys||compact()!==0||compact()!==5||read()!==2)throw Error("Invalid compute limit");
 skip(4);
 if(read()!==program||compact()!==0||compact()!==9||read()!==3)throw Error("Invalid compute price");
 if(i+8>message.length||message.readBigUInt64LE(i)!==BigInt(maxPrice))throw Error("Unexpected reviewed price");
 return i;
}
export function matchesReviewedWalletMessage(expected,actual,maxPrice=0){
 if(!Buffer.isBuffer(expected)||!Buffer.isBuffer(actual)||expected.length!==actual.length)return false;
 if(expected.equals(actual))return true;
 if(!Number.isSafeInteger(maxPrice)||maxPrice<=0)return false;
 try{
  const i=priceOffset(expected,maxPrice);
  return actual.readBigUInt64LE(i)<=BigInt(maxPrice)&&expected.subarray(0,i).equals(actual.subarray(0,i))&&expected.subarray(i+8).equals(actual.subarray(i+8));
 }catch{return false;}
}
