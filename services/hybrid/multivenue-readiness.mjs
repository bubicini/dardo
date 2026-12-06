// Private readiness contract for V4. No heartbeat writer or automatic approval.
// Both workers must report the current owner-approved market/policy identity.
import {lstatSync,openSync,fstatSync,readFileSync,closeSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const key=x=>typeof x==="string"&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x);
const safe=x=>Number.isSafeInteger(x)&&x>=0;
function readPrivate(root,role){
 const dir=lstatSync(root),uid=process.getuid?.();
 if(!dir.isDirectory()||(dir.mode&0o077)!==0||(uid!==undefined&&dir.uid!==uid))throw Error("Private health directory required");
 const fd=openSync(join(root,role+".json"),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=fstatSync(fd);if(!s.isFile()||(s.mode&0o077)!==0||(uid!==undefined&&s.uid!==uid)||s.size<=0||s.size>65536)throw Error("Private health file required");
  const bytes=readFileSync(fd);if(bytes.length!==s.size)throw Error("Health changed");return JSON.parse(bytes.toString("utf8"));
 }finally{closeSync(fd);}
}
export function createMultivenueReadiness({root,manifestSha,approvalId,deploymentSha,now=Date.now,read=readPrivate}){
 if(!isAbsolute(root)||![manifestSha,approvalId,deploymentSha].every(hex))throw Error("Private readiness identity required");
 return (mint,evidenceHash)=>{
  try{
   if(!key(mint)||!hex(evidenceHash))return false;
   const t=now();
   return ["oracle","keeper"].every(role=>{
    const x=read(root,role);
    if(!x||x.role!==role||x.manifestSha!==manifestSha||x.approvalId!==approvalId||x.deploymentSha!==deploymentSha||!safe(x.at)||x.at>t||t-x.at>15000||!safe(x.expiresAt)||x.expiresAt<=t+180000||!Array.isArray(x.markets)||x.markets.length>256)return false;
    const rows=x.markets.filter(m=>m?.mint===mint);
    return rows.length===1&&rows[0].evidenceHash===evidenceHash&&rows[0].ready===true;
   });
  }catch{return false;}
 };
}
