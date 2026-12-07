import {NextResponse,type NextRequest} from "next/server";
import {referenceImageHosts} from "./app/r07/alpha/reference-data";
export function middleware(request:NextRequest){
 const pathname=request.nextUrl.pathname;
 if(pathname.startsWith("/api/")&&!((pathname==="/api/waitlist"&&request.method==="POST")||(["/api/alpha/catalog","/api/alpha/candles","/api/alpha/reference"].includes(pathname)&&["GET","HEAD"].includes(request.method))))return new NextResponse(null,{status:404});
 const nonce=crypto.randomUUID().replaceAll("-","");
 const policy=["default-src 'self'",`script-src 'self' 'nonce-${nonce}'${process.env.NODE_ENV==="development"?" 'unsafe-eval'":""}`,"style-src 'self' 'unsafe-inline'",`img-src 'self' data: ${referenceImageHosts.map(host=>"https://"+host).join(" ")}`,"connect-src 'self'","object-src 'none'","base-uri 'none'","frame-ancestors 'none'","form-action 'self'"].join("; ");
 const headers=new Headers(request.headers);headers.set("Content-Security-Policy",policy);
 const response=NextResponse.next({request:{headers}});response.headers.set("Content-Security-Policy",policy);return response;
}
export const config={matcher:["/","/api/:path*"]};
