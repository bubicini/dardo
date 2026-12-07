import {useEffect} from "react";

// Enhancement only: content remains visible without JS or IntersectionObserver.
export function useStoryReveal(id:string,active:boolean){
 useEffect(()=>{
  if(!active||typeof IntersectionObserver==="undefined"||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  const root=document.getElementById(id);
  if(!root)return;
  const nodes=Array.from(root.querySelectorAll<HTMLElement>("[data-story-reveal]"));
  const observer=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){
    entry.target.setAttribute("data-story-reveal","visible");
    observer.unobserve(entry.target);
   }
  },{threshold:.08,rootMargin:"0px 0px -12px 0px"});
  for(const node of nodes){
   // Don't hide content already in view on hydration or a direct anchor jump.
   if(node.getBoundingClientRect().top>=innerHeight-12){
    node.setAttribute("data-story-reveal","pending");observer.observe(node);
   }
  }
  return()=>{observer.disconnect();for(const node of nodes)node.setAttribute("data-story-reveal","");};
 },[id,active]);
}
