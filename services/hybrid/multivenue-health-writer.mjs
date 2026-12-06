// Only trusted local workers write these private readiness records.
import {lstatSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync,unlinkSync} from "node:fs";
import {join,isAbsolute} from "node:path";
import {randomBytes} from "node:crypto";
export function writeMultivenueHealth({root,role,manifestSha,approvalId,deploymentSha,expiresAt,markets,now=Date.now()}){
 if(!isAbsolute(root)||!["oracle","keeper"].includes(role)||![manifestSha,approvalId,deploymentSha].every(x=>/^[a-f0-9]{64}$/.test(x))||!Number.isSafeInteger(expiresAt)||!Array.isArray(markets)||markets.length>256)throw Error("Invalid worker health");
 const d=lstatSync(root);if(!d.isDirectory()||(d.mode&0o077)!==0||d.uid!==process.getuid())throw Error("Private health directory");
 const path=join(root,role+".json"),temp=join(root,role+"-"+randomBytes(8).toString("hex")+".tmp");
 const fd=openSync(temp,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify({role,manifestSha,approvalId,deploymentSha,expiresAt,at:now,markets}));fsyncSync(fd);}finally{closeSync(fd);}
 try{renameSync(temp,path);}finally{try{unlinkSync(temp);}catch{}}
}
