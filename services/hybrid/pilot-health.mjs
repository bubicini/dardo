// Local-only pilot worker heartbeat. Never used as oracle price evidence.
import {lstatSync,readFileSync,openSync,writeFileSync,closeSync,renameSync,fsyncSync,existsSync} from "node:fs";
import {join} from "node:path";
import {homedir} from "node:os";
const names={oracle:["hybrid-candidate-stage-v1","oracle-warmup.mjs"],keeper:["hybrid-keeper-runtime-v1","keeper-devnet.mjs"]};
const safe=x=>Number.isSafeInteger(x)&&x>=0;
function privatePath(p,dir=false){const s=lstatSync(p);if(!(dir?s.isDirectory():s.isFile())||(s.mode&511)!==(dir?448:384)||s.uid!==process.getuid())throw Error("Private worker heartbeat");}
export function publishPilotHeartbeat(role,data,root=join(homedir(),".dardo-custody")){
 const dir=join(root,names[role][0]),path=join(dir,"pilot-health.json"),temp=join(dir,"pilot-health-"+process.pid+".tmp");
 privatePath(dir,true);if(existsSync(path))privatePath(path);
 const fd=openSync(temp,"wx",0o600);try{writeFileSync(fd,JSON.stringify({role,pid:process.pid,at:Date.now(),...data}));fsyncSync(fd);}finally{closeSync(fd);}
 renameSync(temp,path);
}
export function pilotOpeningReady({root=join(homedir(),".dardo-custody"),now=Date.now(),readProcess=pid=>readFileSync("/proc/"+pid+"/cmdline","utf8").split("\0")}={}){
 try{
  const rows=Object.fromEntries(Object.entries(names).map(([role,[dir,script]])=>{
   const folder=join(root,dir),path=join(folder,"pilot-health.json");privatePath(folder,true);privatePath(path);
   const r=JSON.parse(readFileSync(path,"utf8"));if(r.role!==role||!safe(r.pid)||r.pid<2||!safe(r.at)||r.at>now||now-r.at>30000||!safe(r.deadline)||r.deadline-now<300000||r.active!==true||!readProcess(r.pid).some(x=>x.endsWith("/"+script)||x.endsWith(script)))throw Error("Worker not ready");
   return [role,r];
  }));
  return rows.oracle.eligible===true&&rows.oracle.maxWrites===1280&&safe(rows.oracle.writes)&&rows.oracle.writes>=920&&1280-rows.oracle.writes>=60&&rows.keeper.pending===false&&safe(rows.keeper.remainingFees)&&rows.keeper.remainingFees>=40000;
 }catch{return false;}
}
