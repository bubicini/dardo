export const TCG_MINT="DLGRpmkMGr7J4KD1xR5x2XjaGeQH64PLFQkyxNNSpump";
export const TCG_POOL="9NcS7HT3tfw35PXBhG9JKPqHQnHvTUabQtJiDSMmpVV";
export const TCG_MIGRATION="3YVjsQYBiCMhLkKXmdML8zEYNpD21QXF3E9c2nGYNkP7qmeoW8duwKLz68KmZKaJTbs3DNv2uQVGfPLtniffRc37";
export const TCG_CREATED_AT=1764611329n;
export const TCG_PUBLISHER="d3at7TwCocq3EnkvERgoSpxwZUiQUwuXSnNaZx6HWKh";
export const TCG_CAPITAL=100000000n;
export const TCG_LIMITS=Object.freeze({maxPositionReserve:20000000n,maxTotalReserved:40000000n,maxPositionNotional:250000000n,maxGrossOi:500000000n,maxSkew:250000000n,minDepth:1000000000n,minAge:21600n,maxVolatility:300n,maxLeverage:10,utilization:4000n});
export function isTcgPolicy(p:Record<keyof typeof TCG_LIMITS,bigint|number>|null|undefined){
 return Boolean(p&&Object.keys(TCG_LIMITS).every(key=>p[key as keyof typeof TCG_LIMITS]===TCG_LIMITS[key as keyof typeof TCG_LIMITS]));
}
