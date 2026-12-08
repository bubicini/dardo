import {useEffect} from "react";
// Re-arm only after the element has left a generous viewport buffer. Animating
// transform on an observed element near a zero threshold otherwise self-triggers.
export function useStoryReveal(id:string,active:boolean){
 useEffect(()=>{
  if(!active||id==="trade"||typeof IntersectionObserver==="undefined")return;
  const root=document.getElementById(id);if(!root)return;
  const nodes=Array.from(root.querySelectorAll<HTMLElement>("[data-story-reveal]"));
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  let observer:IntersectionObserver|undefined;
  const outside=new Map<Element,"top"|"bottom">();
  const initialized=new Set<Element>();
  function setup(){
   observer?.disconnect();outside.clear();initialized.clear();
   for(const node of nodes)node.setAttribute("data-story-reveal","");
   if(motion.matches)return;
   observer=new IntersectionObserver(entries=>{
    for(const e of entries){
     const target=e.target;
     if(!initialized.has(target)){initialized.add(target);if(!e.isIntersecting)outside.set(target,e.boundingClientRect.bottom<0?"top":"bottom");else target.setAttribute("data-story-reveal","shown");continue;}
     if(e.isIntersecting){const side=outside.get(target);if(side){outside.delete(target);target.setAttribute("data-story-reveal",side==="top"?"up":"visible");}}
     else if(e.boundingClientRect.bottom<=-80||e.boundingClientRect.top>=innerHeight+80){outside.set(target,e.boundingClientRect.bottom<=-80?"top":"bottom");target.setAttribute("data-story-reveal","");}
    }
   },{threshold:0,rootMargin:"80px 0px 80px 0px"});
   for(const node of nodes)observer.observe(node);
  }
  setup();motion.addEventListener("change",setup);
  return()=>{observer?.disconnect();motion.removeEventListener("change",setup);for(const node of nodes)node.setAttribute("data-story-reveal","");};
 },[id,active]);
}
