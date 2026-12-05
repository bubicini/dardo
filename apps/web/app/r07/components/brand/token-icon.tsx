import { useEffect,useState } from "react";
import type { PreviewMarket } from "../../preview/fixtures";
const cache=new Map<string,Promise<string|null>>();
function mediaUrl(value:unknown):string|null{
 if(typeof value!=="string"||value.length>2048)return null;
 let url=value.trim();
 if(url.startsWith("ipfs://"))url="https://ipfs.io/ipfs/"+url.slice(7).replace(/^ipfs\//,"");
 if(url.startsWith("ar://"))url="https://arweave.net/"+url.slice(5);
 try{
  const u=new URL(url);
  if(u.protocol!=="https:"||u.username||u.password||u.port)return null;
  if(["ipfs.io","gateway.pinata.cloud","cloudflare-ipfs.com","dweb.link","arweave.net","metadata.pump.fun","ipfs.pump.fun","cdn.pump.fun"].includes(u.hostname))return u.href;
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
 cache.set(url,pending);return pending;
}
export function TokenIcon({market,id}:{market:PreviewMarket;id?:string}){
 const [resolved,setResolved]=useState<{uri:string;url:string|null}|null>(null);
 const uri=market.metadataUri;
 useEffect(()=>{let active=true;if(uri)void resolveImage(uri).then(url=>{if(active)setResolved({uri,url});});return()=>{active=false;};},[uri]);
 const image=market.icon?"/r07/"+market.icon+".svg":resolved?.uri===uri?resolved?.url:null;
 return <span id={id} className={`token ${market.color}`}>
  {image?<img key={image} src={image} alt="" width={34} height={34} referrerPolicy="no-referrer" onError={()=>{if(uri)setResolved({uri,url:null});}}/>:<span aria-hidden="true">{market.symbol[0]}</span>}
 </span>;
}
