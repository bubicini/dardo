type ScopedSnapshot={mint:string;timeframe:string;candles:{time:number}[]};
export function createNativeSeriesCache<T extends ScopedSnapshot>(limit?:number):{get(mint:string,timeframe:string):T|null;put(snapshot:T):void};
export function mergeNativeSnapshot<T extends ScopedSnapshot>(baseline:T|null,part:T,tail:boolean):T|null;
