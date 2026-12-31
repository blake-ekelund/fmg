import { normalizeBlogBlocks } from "@/lib/blog/normalize";
import { escapeHtml, renderBlogBlocks, safeUrl } from "@/lib/blog/render";
import { articleSlug, articleTags } from "./blog";
import type { Design, Block } from "./design";

// Never serialize a brief, alternate, source note or review comment to a public output.
function linked(b:Block, markdown=false) {
  const encode=markdown ? (s:string)=>s.replace(/([\\\[\]*_<>\x60#])/g,"\\$1") : escapeHtml;
  const start=b.href && b.label ? b.text.indexOf(b.label) : -1;
  if(start<0) return encode(b.text);
  const url=safeUrl(b.href);
  const link=markdown ? "["+encode(b.label)+"](<"+url+">)" :
    '<a href="'+escapeHtml(url)+'">'+encode(b.label)+'</a>';
  return encode(b.text.slice(0,start))+link+encode(b.text.slice(start+b.label.length));
}

const paragraph=(text:string)=>"<p>"+text.replace(/\n/g,"<br>")+"</p>";

export function blogBlocks(d:Design) {
  const blocks=normalizeBlogBlocks([{type:"intro",html:paragraph(escapeHtml(d.copy)),id:"intro"},...d.blocks.map((b,i)=>{
    const id="b"+i;
    if(b.type==="text")return {type:"paragraph",id,html:paragraph(d.article?linked(b):escapeHtml(b.text))};
    if(b.type==="image")return {type:"image",id,src:b.image,alt:b.alt};
    return {type:b.type,text:b.text,url:b.href,id};
  })],d.brand);
  if(d.article)for(const b of blocks)if(b.type==="closing")b.text="Find your favorite at Sassy+Co.";
  return blocks;
}

export function blogHtml(d:Design) {
  return renderBlogBlocks(blogBlocks(d),d.brand);
}

export function blogMarkdown(d:Design) {
  const data={title:d.headline,slug:articleSlug(d),description:d.article?.description??"",excerpt:d.article?.excerpt??"",
    image:d.article?.image??"",alt:d.article?.alt??"",tags:articleTags(d)};
  const front=Object.entries(data).map(([key,value])=>key+": "+JSON.stringify(value)).join("\n");
  const content=d.blocks.map(b=>{
    if(b.type==="divider")return "---";
    if(b.type==="image")return "!["+b.alt.replace(/[\[\]<>]/g,"")+"](<"+safeUrl(b.image)+">)";
    if(b.type==="heading")return "## "+linked({...b,href:""},true);
    return linked(b.type==="button"?{...b,label:b.text}:b,true);
  });
  return ["---\n"+front+"\n---",d.copy.replace(/([\\\[\]*_<>\x60#])/g,"\\$1"),...content].join("\n\n")+"\n";
}
