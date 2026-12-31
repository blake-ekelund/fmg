import type { EmailBlock, SectionColumn } from "@/components/templates/types";
import { emailLogoFor } from "@/lib/email/brandLogo";
import { escapeHtml } from "@/lib/email/renderBlocks";
import { SLIDE_THEMES } from "@/lib/social/theme";
import type { Block, Brand, Design } from "./design";

export function palette(brand: Brand, tone: Block["tone"]) {
  const ni = brand === "NI";
  const dark = tone === "dark";
  const ink = ni ? "#1F3D35" : "#1A1A1A";
  const light = ni ? "#FBF9F4" : "#FFFFFF";
  const accent = ni ? "#44705F" : "#B3295C";
  return {
    bg: dark ? ink : tone === "tint" ? ni ? "#E9EEE7" : "#F5E7EA" : light,
    ink: dark ? light : ink, accent: dark ? light : accent, onAccent: dark ? ink : "#FFFFFF",
    small: dark ? ni ? "#D7E4D8" : "#F6C2D4" : accent,
    radius: ni ? 4 : 32,
  };
}

export function masthead(brand: Brand) {
  const colors = palette(brand,brand === "NI" ? "dark" : "light");
  const logo = emailLogoFor(brand === "NI" ? "ni" : "sassy", colors.bg);
  return {...logo, ...colors};
}

// Studio, the live preview and the approved handoff all use the same editable
// Templates blocks. No screenshot, model-generated HTML or baked-in typography.
export function emailBlocks(d: Design): EmailBlock[] {
  const ni = d.brand === "NI";
  const header = masthead(d.brand);
  const footer = palette(d.brand,"dark");
  const rows = d.blocks.map((b, i): EmailBlock => {
    const id = "b" + i;
    const p = palette(d.brand,b.tone);
    const href = b.href.startsWith("/") ? "https://" + SLIDE_THEMES[d.brand].site + b.href : b.href;
    const split = b.type === "spotlight";
    const align = split ? "left" : b.align;
    const photo = (id: string): EmailBlock => ({ id, type:"image", src:b.image, alt:b.alt, width:"full",
      align:"center", linkUrl:href, borderRadius:0, padding:0 });
    const cta = (id: string, label: string, padding: number): EmailBlock => ({
      id, type:"button", text:label, url:href, bgColor:p.accent, textColor:p.onAccent,
      align, borderRadius:p.radius, fontSize:15, padding,
    });
    const type = (id: string, text: string, size: number, pad: number, heading = false): EmailBlock => {
      const runs = id.endsWith("detail") ? b.detailRuns : id.endsWith("eyebrow") ? undefined : b.textRuns;
      const value = (runs?.map(r=>r.value).join("") === text ? runs.map(r=>{
        let value=escapeHtml(r.value);
        if (r.bold) value="<strong>"+value+"</strong>";
        if (r.italic) value="<em>"+value+"</em>";
        if (r.underline) value="<u>"+value+"</u>";
        return value;
      }).join("") : escapeHtml(text)).replace(/\n/g,"<br>");
      return { id, type:"text", html:"<p>" + (heading && !ni ? "<strong>"+value+"</strong>" : value) + "</p>",
        fontSize:size, fontFamily:heading && ni ? "serif" : "sans", textAlign:align,
        textColor:size < 14 ? p.small : p.ink, bgColor:p.bg, padding:pad };
    };
    if (b.type === "image") return photo(id);
    if (b.type === "divider") return {id,type:"divider",color:p.small,thickness:1,style:"solid",padding:16};
    if (b.type === "button") return cta(id,b.text,18);
    if (b.type !== "hero" && !split) return type(id,b.text,b.type==="heading"?32:17,18,b.type==="heading");

    const copy: EmailBlock[] = [];
    const space = (height: number) => copy.push({id:id+"s"+copy.length,type:"spacer",height});
    if (!split && b.image) copy.push(photo(id+"photo"));
    if (!split) space(20);
    if (b.kicker) copy.push(type(id+"eyebrow", b.kicker.toUpperCase(),12,split?3:8));
    copy.push(type(id+"headline",b.text,split ? 26 : 36,split?3:8,true));
    if (b.detail) copy.push(type(id+"detail",b.detail,16,split?3:12));
    if (b.label) {
      space(12);
      copy.push(cta(id+"cta",b.label,split?3:8));
    }
    if (!split) space(22);
    const column = (key:string, blocks:EmailBlock[]):SectionColumn => ({
      id:id+key, blocks, weight:1, padding:0, verticalAlign:"middle",bgColor:"",
    });
    const columns = [column("copy",copy)];
    if (split) {
      const product = column("product",[photo(id+"photo")]);
      if (b.align === "right") columns.push(product);
      else columns.unshift(product);
    }
    return { id, type:"section", bgColor:p.bg, bgImage:"", padding:split?24:0,
      gap:split?24:0, stackOnMobile:true, verticalAlign:"middle", columns };
  });
  return [
    { id:"brand", type:"header", logoUrl:header.url, companyName:header.name, bgColor:header.bg, textColor:header.ink, padding:24 },
    ...rows,
    { id:"footer", type:"footer", text:"You’re receiving emails from "+header.name+".", unsubscribeLabel:"Unsubscribe",
      bgColor:footer.bg, textColor:footer.ink, linkColor:footer.ink, fontSize:13, textAlign:"center", padding:24 },
  ];
}
