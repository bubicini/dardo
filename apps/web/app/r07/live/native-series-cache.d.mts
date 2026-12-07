type ScopedSnapshot={mint:string;timeframe:string;candles:{time:number}[]};
export function createNativeSeriesCache<T extends ScopedSnapshot>(limit?:number):{get(mint:string,timeframe:string):T|null;put(snapshot:T):void};
export function mergeNativeSnapshot<T extends ScopedSnapshot>(baseline:T|null,part:T,tail:boolean):T|null;
export function createNativeSeriesReceiver<T extends ScopedSnapshot>(mint:string,timeframe:string,publish:(snapshot:T,tail:boolean)=>void):{revision():number;connected():boolean;resetStream():void;receiveHttp(part:T,startedAt:number):boolean;receiveStream(part:T,tail:boolean):boolean};
