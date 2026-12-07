import {useEffect} from "react";

// Progressive enhancement; no hidden content without a functioning observer.
export function useStoryReveal(id:string,active:boolean){
 useEffect(()=>{
  if(!active||typeof IntersectionObserver==="undefined")return;
  const root=document.getElementById(id);
  if(!root)return;
  const nodes=Array.from(root.querySelectorAll<HTMLElement>("[data-story-reveal]"));
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  let observer:IntersectionObserver|undefined;
  function setup(){
   observer?.disconnect();
   if(motion.matches){for(const node of nodes)node.setAttribute("data-story-reveal","");return;}
   observer=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
     entry.target.setAttribute("data-story-reveal","visible");
     observer?.unobserve(entry.target);
    }
   },{threshold:.05,rootMargin:"0px 0px -6% 0px"});
   for(const node of nodes){
    if(node.getAttribute("data-story-reveal")==="visible")continue;
    if(node.getBoundingClientRect().top>=innerHeight*.72){
     node.setAttribute("data-story-reveal","pending");observer.observe(node);
    }else node.setAttribute("data-story-reveal","visible");
   }
  }
  setup();motion.addEventListener("change",setup);
  return()=>{observer?.disconnect();motion.removeEventListener("change",setup);for(const node of nodes)node.setAttribute("data-story-reveal","");};
 },[id,active]);
}
