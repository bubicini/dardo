// Presentation only. Never use this value for an input, quote or settlement.
export function displayMoney(lamports:bigint):string{
 const neg=lamports<0n,n=neg?-lamports:lamports,sign=neg?"−":"";
 if(n>0n&&n<1_000_000n)return sign+"<0.001 SOL";
 const whole=n/1_000_000_000n,thousandths=n%1_000_000_000n/1_000_000n;
 return sign+String(whole)+(thousandths?"."+String(thousandths).padStart(3,"0").replace(/0+$/,""):"")+" SOL";
}
