import { useEffect,useState } from "react";
import type { PreviewMarket } from "../../preview/fixtures";
import { referenceImageUrl } from "../../alpha/reference-data";
const cache=new Map<string,Promise<string|null>>();
// Exact mint-specific image published by Pump.fun (IPFS CID verified from coin page).
const pinned:Record<string,string>={"5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2":"https://images.pump.fun/coin-image/5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2?ipfs=QmWV8QgmH1gSw41yapzsFwkC8yPbzoSreAcJbzqfvo2sVq&placeholder=none&src=https%3A%2F%2Fcf-ipfs.com%2Fipfs%2FQmWV8QgmH1gSw41yapzsFwkC8yPbzoSreAcJbzqfvo2sVq&variant=80x80"};
function mediaUrl(value:unknown):string|null{
 if(typeof value!=="string"||value.length>2048)return null;
 let url=value.trim();
 if(url.startsWith("ipfs://"))url="https://ipfs.io/ipfs/"+url.slice(7).replace(/^ipfs\//,"");
 if(url.startsWith("ar://"))url="https://arweave.net/"+url.slice(5);
 try{
  const u=new URL(url);
  if(u.protocol!=="https:"||u.username||u.password||u.port)return null;
  if(["ipfs.io","gateway.pinata.cloud","cloudflare-ipfs.com","dweb.link","arweave.net","metadata.pump.fun","ipfs.pump.fun","cdn.pump.fun","cf-ipfs.com","pump.mypinata.cloud","images.pump.fun"].includes(u.hostname))return u.href;
 }catch{}
 return null;
}
function resolveImage(uri:string){
 const url=mediaUrl(uri);if(!url)return Promise.resolve(null);
 if(cache.has(url))return cache.get(url)!;
 const pending=fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",signal:AbortSignal.timeout(6000)}).then(async response=>{
  if(!response.ok)return null;
  const length=Number(response.headers.get("content-length")??0);if(length>65536)return null;
  const body=await response.text();if(body.length>65536)return null;
  return mediaUrl(JSON.parse(body)?.image);
 }).catch(()=>null);
 if(cache.size>=256)cache.delete(cache.keys().next().value!);
 cache.set(url,pending);void pending.then(value=>{if(!value&&cache.get(url)===pending)cache.delete(url);});return pending;
}
export function TokenIcon({market,id}:{market:PreviewMarket;id?:string}){
 const [resolved,setResolved]=useState<{uri:string;url:string|null}|null>(null);
 const uri=market.metadataUri;
 useEffect(()=>{let active=true;if(uri)void resolveImage(uri).then(url=>{if(active)setResolved({uri,url});});return()=>{active=false;};},[uri]);
 const [failed,setFailed]=useState<string[]>([]);
 const [loaded,setLoaded]=useState<string|null>(null);
 const candidates=[referenceImageUrl(market.imageUrl),resolved?.uri===uri?resolved?.url:null,market.mint?pinned[market.mint]:null,
  market.mint==="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2"?"https://ipfs.io/ipfs/QmWV8QgmH1gSw41yapzsFwkC8yPbzoSreAcJbzqfvo2sVq":null,market.mint==="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2"?"https://cf-ipfs.com/ipfs/QmWV8QgmH1gSw41yapzsFwkC8yPbzoSreAcJbzqfvo2sVq":null];
 const image=(market.icon?["/r07/"+market.icon+".svg",...candidates]:candidates).find((value):value is string=>!!value&&!failed.includes(value))??null;
 return <span id={id} className={`token ${market.color}`}>
  <span aria-hidden="true" style={{visibility:image&&loaded===image?"hidden":"visible"}}>{market.symbol[0]}</span>
  {image&&<img key={image} src={image} alt="" width={34} height={34} referrerPolicy="no-referrer" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",borderRadius:"inherit",visibility:loaded===image?"visible":"hidden"}} onLoad={e=>{if(e.currentTarget.naturalWidth>0)setLoaded(image);}} onError={()=>{setFailed(old=>[...old,image]);}}/>}
 </span>;
}
