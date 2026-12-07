// Ten blocks, 100 tokens per block initially; enlarge the labeled scale as needed.
export function communityScale(total:bigint){
 let units=100_000_000n;
 const amount=total>0n?total:0n;
 while(amount>units*10n)units*=10n;
 const fills=Array.from({length:10},(_,i)=>{const rest=amount-BigInt(i)*units;return rest<=0n?0:rest>=units?100:Number(rest*10000n/units)/100;});
 return {units,fills};
}
