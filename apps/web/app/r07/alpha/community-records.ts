import {addressPattern,referenceImageUrl} from "./reference-data.ts";
import type {PreviewMarket} from "../preview/fixtures";
export const COMMUNITY_KEY="dardo.alpha.community.records.v2";
export const LEGACY_MINT="Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk";
export type CommunityRecord={units:string;symbol?:string;name?:string;imageUrl?:string;thumbnail?:string};
export type CommunityRecords=Record<string,CommunityRecord>;
type LocalStore=Pick<Storage,"getItem"|"setItem">;
function object(raw:unknown):Record<string,unknown>{return raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as Record<string,unknown>:{};}
function read(store:LocalStore,key:string){try{return object(JSON.parse(store.getItem(key)??"{}"));}catch{return {};}}
function text(v:unknown,max:number){return typeof v==="string"&&v.trim()?v.trim().slice(0,max):undefined;}
function thumbnail(v:unknown){return typeof v==="string"&&v.length<=40000&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v)?v:undefined;}
function clean(mint:string,units:unknown,info:unknown):CommunityRecord|null{
 if(!addressPattern.test(mint)||typeof units!=="string"||!/^\d{1,30}$/.test(units)||BigInt(units)<=0n)return null;
 const v=object(info);return {units,symbol:text(v.symbol,64)??(mint===LEGACY_MINT?"USELESS":undefined),name:text(v.name,128)??(mint===LEGACY_MINT?"USELESS COIN":undefined),imageUrl:referenceImageUrl(v.imageUrl),thumbnail:thumbnail(v.thumbnail)};
}
export function readCommunityRecords(store:LocalStore):CommunityRecords{
 const result:CommunityRecords={};const current=store.getItem(COMMUNITY_KEY);
 if(current!==null){for(const [mint,v] of Object.entries(read(store,COMMUNITY_KEY))){const row=clean(mint,object(v).units,v);if(row)result[mint]=row;}return result;}
 const totals=read(store,"dardo.alpha.community.virtual.v1"),metadata=read(store,"dardo.alpha.community.metadata.v1");
 const catalog=read(store,"dardo.alpha.references.v1");
 const references=Array.isArray(catalog.markets)?catalog.markets.map(object):[];
 for(const [mint,units] of Object.entries(totals)){const cached=references.find(m=>m.mint===mint);const previous=object(metadata[mint]);const row=clean(mint,units,{...cached,...previous,imageUrl:referenceImageUrl(previous.imageUrl)??referenceImageUrl(cached?.imageUrl)});if(row)result[mint]=row;}
 return result;
}
export function saveCommunityRecords(store:LocalStore,records:CommunityRecords){store.setItem(COMMUNITY_KEY,JSON.stringify(records));}
export function mergeCommunityIdentity(row:CommunityRecord,m:Pick<PreviewMarket,"symbol"|"name"|"imageUrl">):CommunityRecord{
 return {...row,symbol:row.symbol??text(m.symbol,64),name:row.name??text(m.name,128),imageUrl:row.imageUrl??referenceImageUrl(m.imageUrl)};
}
// Optional durable raster thumbnail, only from a validated provider image.
// CORS-denied images retain their exact URL and stable symbol fallback.
export function captureCommunityThumbnail(url:string):Promise<string|undefined>{
 const safe=referenceImageUrl(url);if(!safe)return Promise.resolve(undefined);
 return new Promise(resolve=>{const image=new Image();let done=false;const finish=(value?:string)=>{if(done)return;done=true;window.clearTimeout(timer);image.onload=null;image.onerror=null;resolve(value);};const timer=window.setTimeout(()=>finish(),3500);image.crossOrigin="anonymous";image.referrerPolicy="no-referrer";image.onload=()=>{try{const canvas=document.createElement("canvas");canvas.width=64;canvas.height=64;const context=canvas.getContext("2d");if(!context||!image.naturalWidth||!image.naturalHeight){finish();return;}const size=Math.min(image.naturalWidth,image.naturalHeight);context.drawImage(image,(image.naturalWidth-size)/2,(image.naturalHeight-size)/2,size,size,0,0,64,64);finish(thumbnail(canvas.toDataURL("image/png")));}catch{finish();}};image.onerror=()=>finish();image.src=safe;});
}

/** Starter balances are virtual Alpha examples only, separate from real custody. */
export function seedEmptyCommunityRecords(records:CommunityRecords):CommunityRecords{
 if(Object.keys(records).length)return records;
 return {
  "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM":{symbol:"CLAUDIA",name:"CLAUDIA",units:"1200000000"},
  "6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx":{symbol:"STONK",name:"STONK",units:"840000000"},
  [LEGACY_MINT]:{symbol:"USELESS",name:"USELESS COIN",units:"360000000"},
  "5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2":{symbol:"TROLL",name:"TROLL",units:"650000000"}
 };
}
export function initializeCommunityRecords(store:LocalStore):CommunityRecords{
 const raw=store.getItem(COMMUNITY_KEY),current=readCommunityRecords(store);
 // Only initialize a genuinely empty account or migrate legacy data. Never
 // overwrite a populated or unreadable existing v2 record with example balances.
 if(raw!==null&&raw.trim()!=="{}"){
  // Preserve the old NIO record in storage; substitute only its editorial slot.
  const nio=current["7SL2VnfYsChvog5oQY9Nmtqu1wceaMiQzWoqoLQpump"];
  if(nio&&!current[LEGACY_MINT]){const next={...current,[LEGACY_MINT]:{symbol:"USELESS",name:"USELESS COIN",units:"360000000"}};saveCommunityRecords(store,next);return next;}
  return current;
 }
 const next=seedEmptyCommunityRecords(current);
 saveCommunityRecords(store,next);
 return next;
}
