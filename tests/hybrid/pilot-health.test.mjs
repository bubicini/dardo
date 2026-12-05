import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pilotOpeningReady} from "../../services/hybrid/pilot-health.mjs";
const now=1700000000000;
function fixture(){
 const root=mkdtempSync(join(tmpdir(),"dardo-pilot-health-"));
 const dirs={oracle:"hybrid-candidate-stage-v1",keeper:"hybrid-keeper-runtime-v1"};
 for(const d of Object.values(dirs))mkdirSync(join(root,d),{mode:0o700});
 const rows={oracle:{role:"oracle",pid:11,at:now,deadline:now+600000,active:true,eligible:true,maxWrites:1280,writes:1000},keeper:{role:"keeper",pid:12,at:now,deadline:now+600000,active:true,pending:false,remainingFees:1000000}};
 const save=(role,patch={})=>writeFileSync(join(root,dirs[role],"pilot-health.json"),JSON.stringify({...rows[role],...patch}),{mode:0o600});
 save("oracle");save("keeper");
 const readProcess=pid=>[pid===11?"services/hybrid/oracle-warmup.mjs":"services/hybrid/keeper-devnet.mjs"];
 return {root,save,check:(opts={})=>pilotOpeningReady({root,now,readProcess,...opts}),close:()=>rmSync(root,{recursive:true,force:true})};
}
test("opening requires both fresh worker heartbeats with time and fee runway",()=>{
 const f=fixture();try{assert.equal(f.check(),true);f.save("oracle",{eligible:false});assert.equal(f.check(),false);f.save("oracle",{writes:1221});assert.equal(f.check(),false);f.save("oracle");f.save("keeper",{pending:true});assert.equal(f.check(),false);f.save("keeper",{remainingFees:39999});assert.equal(f.check(),false);f.save("keeper",{deadline:now+299999});assert.equal(f.check(),false);}finally{f.close();}
});
test("missing or stale process evidence fails closed",()=>{
 const f=fixture();try{assert.equal(f.check({readProcess:()=>[]}),false);f.save("keeper",{at:now-30001});assert.equal(f.check(),false);f.save("keeper",{active:false});assert.equal(f.check(),false);}finally{f.close();}
});
