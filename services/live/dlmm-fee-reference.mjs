// Meteora SDK reference, 1532e540db41ac405dbf4c5bb2ddfceaa1f98ff1:
// commons/src/extensions/lb_pair.rs and constants.rs. Not verified ELF correspondence.
const FEE_PRECISION=1000000000n,MAX_FEE_RATE=100000000n;
const req=(ok,m)=>{if(!ok)throw Error(m);};
const min=(a,b)=>a<b?a:b,ceil=(a,b)=>(a+b-1n)/b;
const bounded=(x,max)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
export function dlmmFeeReference({baseFactor,binStep,baseFeePowerFactor,variableFeeControl,volatilityAccumulator,maxVolatilityAccumulator}){
 req(bounded(baseFactor,65535)&&bounded(binStep,10000)&&binStep>0&&bounded(baseFeePowerFactor,18)&&bounded(variableFeeControl,4294967295)&&bounded(volatilityAccumulator,4294967295)&&bounded(maxVolatilityAccumulator,4294967295)&&volatilityAccumulator<=maxVolatilityAccumulator,"dlmm-fee-input");
 const step=BigInt(binStep),control=BigInt(variableFeeControl);
 const base=BigInt(baseFactor)*step*10n*10n**BigInt(baseFeePowerFactor);
 const variable=v=>ceil(control*(BigInt(v)*step)**2n,100000000000n);
 return {baseFeeRate:base,storedVariableFeeRate:variable(volatilityAccumulator),storedTotalFeeRate:min(base+variable(volatilityAccumulator),MAX_FEE_RATE),
  maxConfiguredFeeRate:min(base+variable(maxVolatilityAccumulator),MAX_FEE_RATE),feePrecision:FEE_PRECISION};
}
export function readDlmmFeeReference(data){
 req(Buffer.isBuffer(data)&&data.length===904,"dlmm-fee-layout");
 const parameters={baseFactor:data.readUInt16LE(8),binStep:data.readUInt16LE(80),baseFeePowerFactor:data[34],
  variableFeeControl:data.readUInt32LE(16),maxVolatilityAccumulator:data.readUInt32LE(20),volatilityAccumulator:data.readUInt32LE(40)};
 const functionType=data[35],collectFeeMode=data[36];
 req(functionType<=2&&collectFeeMode<=1,"dlmm-unknown-fee-mode");
 return {...parameters,functionType,collectFeeMode,...dlmmFeeReference(parameters),feeModel:"sdk-reference-stored-and-configured-bound-not-live-quote",limitOrdersIncluded:false,executionAuthorized:false};
}
