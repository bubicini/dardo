// Offline assessment of finalized reserve observations, not a signed oracle.
// Matches duration-weighted windows, source cadence, ring size and recovery.
const abs=x=>x<0n?-x:x, max=(a,b)=>a>b?a:b;
const deviation=(a,b)=>b>0n?(abs(a-b)*10000n+b-1n)/b:65535n;
const within=(a,b,limit)=>b>0n&&abs(a-b)*10000n<=b*limit;
export function assessReserveSeries(rows){
 if(!Array.isArray(rows)||rows.length>1000)throw Error("reserve-series-bound");
 let ring=[],previous=null,recovery=0,status="Warmup";
 const results=[];
 for(const row of rows){
  const unavailable=(reason)=>{ring=[];recovery=0;status="Warmup";results.push({status:"Unknown",reason,highCap:false,evaluable:false});};
  if(!row||row.valid!==true){unavailable("missing-or-invalid-observation");continue;}
  if(!Number.isSafeInteger(row.time)||!Number.isSafeInteger(row.slot)||row.slot<=0||!Number.isSafeInteger(row.observedTime)||row.observedTime<row.time||row.observedTime-row.time>15||
    typeof row.mark!=="string"||!/^[1-9][0-9]{0,23}$/.test(row.mark)||typeof row.depth!=="string"||!/^[1-9][0-9]{0,19}$/.test(row.depth)){unavailable("invalid-observation");continue;}
  if(previous&&(row.slot<=previous.slot||row.time<=previous.time)){unavailable("nonmonotonic-observation");continue;}
  if(ring.length){
   const gap=row.time-ring.at(-1).time;
   if(gap<5){unavailable("cadence-too-fast");previous=row;continue;}
   if(gap>10){ring=[];recovery=0;status="Warmup";}
  }
  previous=row;ring.push({...row,p:BigInt(row.mark)});if(ring.length>64)ring.shift();
  if(ring[0].time>row.time-300){results.push({status:"Warmup",highCap:false,evaluable:false});continue;}
  let fast=0n,slow=0n;
  for(let i=0;i<ring.length;i++){
   const p=ring[i],end=BigInt(ring[i+1]?.time??row.time),t=BigInt(p.time);
   fast+=p.p*max(0n,end-max(t,BigInt(row.time-30)));
   slow+=p.p*max(0n,end-max(t,BigInt(row.time-300)));
  }
  fast/=30n;slow/=300n;
  const sf=deviation(BigInt(row.mark),fast),fs=deviation(fast,slow);
  const assessed=sf>300n||fs>400n?"Halted":sf>100n||fs>200n?"ReduceOnly":"Active";
  if(assessed==="Active"){recovery=Math.min(3,recovery+1);if(recovery>=3)status="Active";}
  else if(assessed==="ReduceOnly"){if(status!=="Halted")status="ReduceOnly";recovery=0;}
  else{status="Halted";recovery=0;}
  results.push({status,evaluable:true,highCap:status==="Active"&&within(BigInt(row.mark),fast,25n)&&within(fast,slow,40n),spotFastBps:String(sf),fastSlowBps:String(fs)});
 }
 const evaluated=results.filter(x=>x.evaluable),high=evaluated.filter(x=>x.highCap).length;
 return {samples:results.length,evaluable:evaluated.length,highCapSamples:high,unknown:results.filter(x=>x.status==="Unknown").length,warmup:results.filter(x=>x.status==="Warmup").length,
  coherentFractionOfEvaluable:evaluated.length?high/evaluated.length:null,latest:results.at(-1)??null,actualSignedOracleAvailabilityProven:false,executionAuthorized:false};
}
