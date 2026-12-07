// Preserve the user's absolute replay time or relative offset from the live tail.
export type LogicalRange={from:number;to:number};
export type ReplayWindow={first:number;last:number;count:number;unit:number};
export function preserveReplayRange(range:LogicalRange,previous:ReplayWindow,next:ReplayWindow,follow:boolean):LogicalRange{
 const width=range.to-range.from;
 if(follow){const to=next.count-1+(range.to-(previous.count-1));return {from:to-width,to};}
 const from=(previous.first+range.from*previous.unit-next.first)/next.unit;
 const to=(previous.first+range.to*previous.unit-next.first)/next.unit;
 // Only clamp once the selected history actually expires from the bounded tape.
 if(to<0)return {from:0,to:Math.max(1,to-from)};
 return {from,to};
}
