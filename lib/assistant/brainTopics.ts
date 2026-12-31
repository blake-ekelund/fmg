import { productCopyGuide, copySkillId, type CopyAudience } from "./productCopySkills";
import { emailSkill } from "@/lib/studio/emailSkill";
import { niSkill } from "@/lib/studio/niSkill";
import { sassySkill } from "@/lib/studio/sassySkill";
import { blogGuide } from "@/lib/studio/blogSkill";
import { socialGuide } from "@/lib/studio/socialSkill";
import { artworkGuide } from "./artworkSkills";
import { niBrandGuide } from "./niBrandGuide";
import { sassyBrandGuide } from "./sassyBrandGuide";
import { services, type ServiceKey } from "./integrationCatalog";

// A built-in guide is the fallback until the owner approves an edited version.
export type Topic = {
  id: string;
  section: "Company" | "Brands" | "Strategy" | "Skills" | "Knowledge & Examples" | "Integrations";
  integration?: ServiceKey;
  title: string;
  question: string;
  starter: string;
  builtIn?: string;
  master?: boolean;
  inherits?: string;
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
      [ni?niSkill:sassySkill,emailSkill].join("\n\n"),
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
  return [...creative,artwork,...copy].map(skill => ({...skill, inherits:brand.toLowerCase()}));
});

export const topics: Topic[] = [
  {
    id: "company", section: "Company", title: "Fragrance Marketing Group",
    question: "Why did FMG start, and what should every teammate understand about our two brands?",
    starter: `Fragrance Marketing Group creates fragrance-led personal care for shoppers and retail partners. Our two brands share a team and product knowledge while giving customers two different ways to discover fragrance.

Natural Inspirations brings a little more care to everyday routines. Sassy + Co helps shoppers express personality through scent and pick a gift that feels personal.

Use plain, practical language for FMG and retail partners. For shoppers, lead with the individual brand and the product they are considering.`,
    link: "/sales-hub",
  },
  {
    id: "ni", section: "Brands", title: "Natural Inspirations",
    question: "Which part of the Natural Inspirations brand guide would you like to improve?",
    starter: "", master: true, builtIn: niBrandGuide,
  },
  {
    id: "sassy", section: "Brands", title: "Sassy+Co",
    question: "Which character or part of the Sassy+Co brand guide would you like to improve?",
    starter: "", master: true, builtIn: sassyBrandGuide,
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
    id: "ni-example", section: "Knowledge & Examples", title: "Natural Inspirations · Examples we love",
    question: "Which email, caption, product description or photo should Sage learn from? Add a short excerpt or a link and describe what works.",
    starter: `Agave Pear Hand + Face Wash, 102-00-07

“A fresh start at the sink. Crisp citrus and delicate pear give Agave Pear its light, just-sweet-enough scent.”

The everyday moment and precise scent detail make it easy to imagine using the wash.`,
  },
  {
    id: "sassy-example", section: "Knowledge & Examples", title: "Sassy+Co · Examples we love",
    question: "Which Sassy+Co email, caption, photo or product description gets the character right? Add a line or link and describe what works.",
    starter: `Fierce Vibes Mini Hand Crème, 123-00-07

“For the friend who booked the flights, picked the restaurant and packed snacks. A little Fierce Vibes for her carry-on.”

A specific person makes the gift easy to imagine. Lead with the product name and use Agave Pear as a fragrance detail where appropriate.`,
  },
  ...services.map((service): Topic => ({
    id: "integration-" + service.key, section: "Integrations", integration: service.key,
    title: service.name, starter: "",
    question: "What should Sage check when helping with " + service.name + "?",
    builtIn: "## How FMG uses it\n" + service.summary + "\n\n## What Sage should check\n" + service.check,
  })),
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
