import { productCopyGuide, copySkillId, type CopyAudience } from "./productCopySkills";
import { emailSkill } from "@/lib/studio/emailSkill";
import { niSkill } from "@/lib/studio/niSkill";
import { cast, sassySkill } from "@/lib/studio/sassySkill";
import { blogGuide } from "@/lib/studio/blogSkill";
import { socialGuide } from "@/lib/studio/socialSkill";
import { artworkGuide } from "./artworkSkills";

// A built-in guide is the fallback until the owner approves an edited version.
export type Topic = {
  id: string;
  section: "Company" | "Brands" | "Strategy" | "Skills" | "Knowledge & Examples";
  title: string;
  question: string;
  starter: string;
  builtIn?: string;
  skillGroup?: "Natural Inspirations" | "Sassy+Co" | "Shared skills";
  copyAudience?: CopyAudience;
  artwork?: "NI"|"Sassy";
  format?: "Email" | "Blog" | "Social";
  link?: string;
};

const studioSkills:Topic[]=(["NI","Sassy"] as const).flatMap(brand=>{
  const ni=brand==="NI";
  const label:NonNullable<Topic["skillGroup"]>=ni?"Natural Inspirations":"Sassy+Co";
  const formats={email:"Email",blog:"Blog",social:"Social"} as const;
  const creative = (["email","blog","social"] as const).map(kind=>({
    id:(ni?"ni":"sassy")+"-"+kind,section:"Skills" as const,
    skillGroup:label,format:formats[kind],title:label+" · "+formats[kind],
    builtIn:kind==="blog"?blogGuide(brand):kind==="social"?socialGuide(brand):
      [ni?niSkill:sassySkill,!ni && cast,emailSkill].filter(Boolean).join("\n\n"),
    question:"What should Sage do differently on "+label+" "+kind+" drafts? Include a specific example.",
    starter:"",link:"/studio",
  }));
  const copy = (["shopper","wholesale"] as const).map(copyAudience => ({
    id:copySkillId(brand,copyAudience), section:"Skills" as const, skillGroup:label, copyAudience,
    title:label+" · Product copy · "+(copyAudience==="shopper"?"Shoppers":"Wholesale"),
    builtIn:productCopyGuide(brand,copyAudience), starter:"", link:"/products",
    question:"How should Sage describe "+label+" products for "+(copyAudience==="shopper"?"shoppers":"retail buyers")+"? Give a specific example.",
  }));
  const artwork:Topic={
    id:(ni?"ni":"sassy")+"-artwork",section:"Skills",skillGroup:label,artwork:brand,
    title:label+" · Artwork",builtIn:artworkGuide(brand),starter:"",link:"/studio",
    question:"What should change about the scenes, packaging checks or visual direction for "+label+"?",
  };
  return [...creative,artwork,...copy];
});

export const topics: Topic[] = [
  {
    id: "company", section: "Company", title: "Fragrance Marketing Group",
    question: "Why did FMG start, and what should every teammate understand about our two brands?",
    starter: `Fragrance Marketing Group creates fragrance-led personal care for shoppers and retail partners. Our two brands share a team and product knowledge while giving customers two different ways to discover fragrance.

Natural Inspirations brings a little of the spa into everyday routines. Sassy + Co helps shoppers express personality through scent and pick a gift that feels personal.

Use plain, practical language for FMG and retail partners. For shoppers, lead with the individual brand and the product they are considering.`,
    link: "/sales-hub",
  },
  {
    id: "ni", section: "Brands", title: "Natural Inspirations",
    question: "What should Natural Inspirations always sound like, and which phrases feel wrong?",
    starter: `Audience and promise
Speak to someone choosing personal care for its fragrance, texture and the experience of using it. Help them imagine a familiar routine with a little more care.

Voice
Warm, sensory and quietly confident. Start with a recognizable moment and one specific scent detail. Avoid medical promises, pressure to buy and generic luxury language.

Photography
Use soft directional light, tactile surfaces and a subtle botanical or scent cue. Give the package space and keep the label clear.`,
  },
  {
    id: "sassy", section: "Brands", title: "Sassy + Co",
    question: "Where should we use “Sassy + Co” and when, if ever, should we say “Sassy by Natural Inspirations”?",
    starter: `Audience and promise
Speak to the shopper drawn to a memorable mood, expressive packaging or a gift that immediately reminds them of someone.

Voice
Confident, playful and direct. Let the product name carry the personality. Use short lines, one good joke and a recognizable situation. Skip forced slang and put-downs.

Photography
Use graphic color, an unexpected prop and a confident crop. Let the actual packaging guide the palette. Keep every word on the label legible.`,
  },
  {
    id: "ni-strategy", section: "Strategy", title: "Natural Inspirations priorities",
    question: "Which audience, collection and business outcome matter most for Natural Inspirations this quarter?",
    starter: `Help shoppers discover a fragrance and see how it fits their routine. Show another available format in that scent when it makes sense. Track visits to related items and purchases.

For retail buyers, give a display or gifting idea suited to the store. Confirm availability before recommending an assortment.`,
    link: "/marketing/plan",
  },
  {
    id: "sassy-strategy", section: "Strategy", title: "Sassy + Co priorities",
    question: "What should Sassy lead with this quarter, and how will we know it worked?",
    starter: `Start gift discovery with a personality or occasion. Test “Who would you give this to?” with short social posts that lead to a relevant product page. Measure product visits and purchases.

Help retail buyers put together a gift display that makes different personalities easy to shop.`,
    link: "/marketing/plan",
  },
  ...studioSkills,
  {
    id: "photo", section: "Skills", skillGroup: "Shared skills", title: "Higgsfield photography",
    question: "What must every product photo get right before we would use it?",
    starter: `## Plan the photo
Choose the main product from the reference photo. Check the label and shape against the other photos.
Describe the light, camera angle, surface and props. Leave room for any words the designer will add.

## Check the result
Compare the packaging, proportions, colors and every word on the label with the original.
Use scent cues without implying ingredients. Keep new work in AI Images until someone chooses to move it.`,
    link: "/marketing/ai-images",
  },
  {
    id: "catalog", section: "Skills", skillGroup: "Shared skills", title: "Catalog planning",
    question: "What makes a catalog page ready for a wholesale buyer?",
    starter: `## Plan the pages
Start with the reader and the products to feature. List the pages in order, then choose the products and images for each page.
Group by fragrance, personality or occasion to fit the brand.

## Check the catalog
Verify product codes, sizes, photos, pack quantities and prices. Flag duplicates and missing details.
Keep wholesale terms out of shopper materials. Preserve approved pages when making revisions.`,
    link: "/products",
  },
  {
    id: "standards", section: "Knowledge & Examples", title: "Product facts and terminology",
    question: "What is the approved ExSeed® wording, and which formulas can use it?",
    starter: `Choose the SKU and brand first. Use current product records for names, sizes, pricing and availability. Check packaging and approved product details before making a claim.

Keep internal fragrance names separate from public product names. If a scent could refer to several products, ask which one. Flag conflicting terminology for review.`,
    link: "/products",
  },
  {
    id: "ni-example", section: "Knowledge & Examples", title: "Natural Inspirations example",
    question: "Which line or image best captures Natural Inspirations, and why?",
    starter: `Agave Pear Hand + Face Wash, 102-00-07

“A fresh start at the sink. Crisp citrus and delicate pear give Agave Pear its light, just-sweet-enough scent.”

The everyday moment and precise scent detail make it easy to imagine using the wash.`,
  },
  {
    id: "sassy-example", section: "Knowledge & Examples", title: "Sassy + Co example",
    question: "Which Sassy line would we happily use again, and where does playful go too far?",
    starter: `Fierce Vibes Mini Hand Crème, 123-00-07

“For the friend who booked the flights, picked the restaurant and packed snacks. A little Fierce Vibes for her carry-on.”

A specific person makes the gift easy to imagine. Lead with the product name and use Agave Pear as a fragrance detail where appropriate.`,
  },
];

export type BrainRow = {
  topic: string;
  revision: number;
  action: "draft" | "approve" | "pause";
  content: string;
  approved: string | null;
  saved_at: string;
};
export type BrainPage = Topic & { current: BrainRow | null };
