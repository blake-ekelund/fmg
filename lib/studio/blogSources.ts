import { StudioError } from "./design";

// The caller chooses a topic, never an arbitrary network destination.
const base="https://www.aad.org/public/everyday-care/skin-care-";
export const reading = {
  drySkin:base+"basics/dry/dermatologists-tips-relieve-dry-skin",
  hands:base+"basics/dry/coronavirus-handwashing",
  moisturizers:base+"basics/dry/pick-moisturizer",
  testing:base+"secrets/prevent-skin-problems/test-skin-care-products",
};

export async function readSources(topics:unknown) {
  if(!Array.isArray(topics) || !topics.length || topics.length>3 ||
    topics.some(k=>typeof k!=="string" || !Object.hasOwn(reading,k)))
    throw new StudioError("Select one to three topics from the Studio reading list.");
  return Promise.all([...new Set(topics as (keyof typeof reading)[])].map(async topic=>{
    const url=reading[topic];
    try{
      const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(7000),next:{revalidate:21600}});
      if(!response.ok || !response.headers.get("content-type")?.includes("text/html"))throw new Error();
      const page=(await response.text()).slice(0,600000);
      const main=page.match(/<main\b[^>]*>([\s\S]+?)<\/main>/i)?.[1]??"";
      const text=main.replace(/<(script|style|nav|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi," ")
        .replace(/<[^>]+>/g," ").replace(/&(?:nbsp|#160);/gi," ").replace(/&amp;/g,"&")
        .replace(/&(?:rsquo|#39);/gi,"’").replace(/\s+/g," ").trim().slice(0,14000);
      if(text.length<500 || !/skin/i.test(text))throw new Error();
      return {url,text};
    }catch{
      return {url,unavailable:true,instruction:"Do not cite this page. Leave out unverified facts."};
    }
  }));
}
