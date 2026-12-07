import {useEffect} from "react";
// Re-enter from either edge; never hide an already visible element on initial hydration.
export function useStoryReveal(id:string,active:boolean){
 useEffect(()=>{
  if(!active||typeof IntersectionObserver==="undefined")return;
  const root=document.getElementById(id);if(!root)return;
  const nodes=Array.from(root.querySelectorAll<HTMLElement>("[data-story-reveal]"));
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  let observer:IntersectionObserver|undefined;
  const outside=new Map<Element,"top"|"bottom">();
  function setup(){
   observer?.disconnect();outside.clear();
   for(const node of nodes)node.setAttribute("data-story-reveal","");
   if(motion.matches)return;
   observer=new IntersectionObserver(entries=>{
    for(const e of entries){
     if(e.isIntersecting){const side=outside.get(e.target);e.target.setAttribute("data-story-reveal",side==="top"?"up":"visible");outside.delete(e.target);}
     else if(e.boundingClientRect.bottom<=0||e.boundingClientRect.top>=innerHeight){outside.set(e.target,e.boundingClientRect.bottom<=0?"top":"bottom");e.target.setAttribute("data-story-reveal","");}
    }
   },{threshold:0,rootMargin:"0px"});
   for(const node of nodes)observer.observe(node);
  }
  setup();motion.addEventListener("change",setup);
  return()=>{observer?.disconnect();motion.removeEventListener("change",setup);for(const node of nodes)node.setAttribute("data-story-reveal","");};
 },[id,active]);
}
