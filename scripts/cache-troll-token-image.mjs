// Best-effort local presentation cache for exact TROLL mint. No RPC, no key,
// no arbitrary user URL, no raw SVG from the network. Only raster bytes are embedded.
import {existsSync,readFileSync,writeFileSync,renameSync,rmSync} from "node:fs";
const target="apps/web/public/r07/troll-token-cached.svg";
const cid="QmWV8QgmH1gSw41yapzsFwkC8yPbzoSreAcJbzqfvo2sVq";
const mint="5UUH9RTDiSpq6HKS6bp4NdU9PNJpXRXuiw6ShBTBhgH2";
const urls=[`https://ipfs.io/ipfs/${cid}`,`https://cf-ipfs.com/ipfs/${cid}`,`https://images.pump.fun/coin-image/${mint}?ipfs=${cid}&placeholder=none&src=${encodeURIComponent("https://cf-ipfs.com/ipfs/"+cid)}&variant=80x80`];
function raster(b){
 if(b.length<32||b.length>2097152)return null;
 if(b.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"))&&b.toString("ascii",12,16)==="IHDR")return "image/png";
 if(b[0]===255&&b[1]===216&&b[2]===255&&b.at(-2)===255&&b.at(-1)===217)return "image/jpeg";
 if(b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP"&&b.readUInt32LE(4)+8===b.length)return "image/webp";
 if(["GIF87a","GIF89a"].includes(b.toString("ascii",0,6))&&b.at(-1)===59)return "image/gif";
 return null;
}
async function retrieve(url){
 const res=await fetch(url,{redirect:"follow",signal:AbortSignal.timeout(7000),headers:{accept:"image/png,image/jpeg,image/webp,image/gif"}});
 if(!res.ok||!res.body||!res.url.startsWith("https:"))throw Error("image-http");
 const reader=res.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2097152)throw Error("image-limit");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 const bytes=Buffer.concat(chunks),mime=raster(bytes);if(!mime)throw Error("image-format");
 return {bytes,mime};
}
try{
 if(existsSync(target)&&readFileSync(target,"utf8").startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\""))console.log("DARDO_TOKEN_IMAGE_CACHED");
 else{
  const {bytes,mime}=await Promise.any(urls.map(retrieve));
  const tmp=target+".tmp-"+process.pid;
  try{
   writeFileSync(tmp,`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><image width="80" height="80" preserveAspectRatio="xMidYMid slice" href="data:${mime};base64,${bytes.toString("base64")}"/></svg>\n`,{flag:"wx"});renameSync(tmp,target);
  }finally{rmSync(tmp,{force:true});}
  console.log("DARDO_TOKEN_IMAGE_CACHED");
 }
}catch{console.log("DARDO_TOKEN_IMAGE_UNAVAILABLE: initials retained; no broken image");}
