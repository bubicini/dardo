// Documented accounting: pump-public-docs e244b35ba70864c029411e81ed1bbd4dee4d2926.
// No source integrity, execution-depth or economic safety certification.
const U64=(1n<<64n)-1n,I128=1n<<127n;
const u64=x=>typeof x==="bigint"&&x>=0n&&x<=U64;
const req=(v,m)=>{if(!v)throw Error(m);};
export function documentedPumpReserves({base,quote,virtualQuote,protocolFees,creatorFees,decimals}){
 req([base,quote,protocolFees,creatorFees].every(u64)&&base>0n&&quote>0n&&typeof virtualQuote==="bigint"&&virtualQuote>=-I128&&virtualQuote<I128&&Number.isInteger(decimals)&&decimals>=0&&decimals<=9,"pump-reserve-input");
 const accrued=protocolFees+creatorFees,physical=quote-accrued,effective=quote+virtualQuote,boost=virtualQuote+accrued;
 req(accrued<=U64&&physical>0n&&effective>0n&&effective<=U64,"pump-reserve-backing");
 req(boost>=0n,"pump-negative-boost");
 const mark=effective*10n**BigInt(9+decimals)/base;
 const candidateDepth=(effective<physical?effective:physical)*49n/10000n;
 req(mark>0n&&candidateDepth>0n,"pump-reserve-dust");
 return {effectiveQuote:effective,physicalQuote:physical,boostQuote:boost,accrued,mark,candidateDepth,priceModel:"documented-effective-quote",depthModel:"49bps-physical-bounded-heuristic",executionAuthorized:false};
}
