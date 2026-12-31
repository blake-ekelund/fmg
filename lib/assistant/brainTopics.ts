import { emailSkill } from "@/lib/studio/emailSkill";
import { niSkill } from "@/lib/studio/niSkill";
import { sassySkill } from "@/lib/studio/sassySkill";
import { blogGuide } from "@/lib/studio/blogSkill";
import { socialGuide } from "@/lib/studio/socialSkill";

// Built-ins come from the same modules Sage uses. Only the separate brand
// note participates in the owner's approval and version history.
export type Topic = {
  id: string;
  section: "Company" | "Brands" | "Strategy" | "Skills" | "Knowledge & Examples";
  title: string;
  question: string;
  starter: string;
  builtIn?: string;
  link?: string;
};

const studioSkills:Topic[]=(["NI","Sassy"] as const).flatMap(brand=>{
  const ni=brand==="NI";
  const label=ni?"Natural Inspirations":"Sassy+Co";
  return (["email","blog","social"] as const).map(kind=>({
    id:(ni?"ni":"sassy")+"-"+kind,section:"Skills" as const,
    title:label+" · "+(kind==="email"?"Email":kind==="blog"?"Blog":"Social"),
    builtIn:kind==="blog"?blogGuide(brand):kind==="social"?socialGuide(brand):emailSkill+"\n\n"+(ni?niSkill:sassySkill),
    question:"What should Sage do differently on "+label+" "+kind+" drafts? Include a specific example.",
    starter:"",link:"/studio",
  }));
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
    id: "email-design", section: "Skills", title: "Email art direction",
    question: "Which emails should Sage use as design references for each brand? What should a reader notice first?",
    starter: `Design one clear path from the subject to the product to one action. Give the first screen a short headline and a recognizable product. Pair the front photo with its exact name, scent and size. Add a second image only when it shows the same product in use and adds something new.

For Natural Inspirations, give a light background room to breathe. Use a spruce wordmark, serif headlines and soft botanical color. For Sassy + Co, try a bolder line in sans serif with blush and a single punch of pink.

Keep words editable and readable with images blocked. Check the desktop and phone layouts, photo labels, link destination, alt text and unsubscribe footer before review.`,
    link: "/studio",
  },
  {
    id: "email-writing", section: "Skills", title: "Email copy and merchandising",
    question: "How should an email sound to a shopper or a retail buyer? Add examples of openings and buttons you like.",
    starter: `Give the reader a reason to open the email and then a new detail in the preview line. Lead with a moment they recognize. For a hand crème, try “After the last dish is dry” followed by a line about keeping a tube by the sink. Choose a concrete button such as “Shop hand crème”.

Write to shoppers about the occasion, scent and format. For wholesale, speak to assortment, display or replenishment. Verify the product, fragrance, size, audience price, offer terms and URL. A fragrance name alone cannot support an ingredient or performance claim. Omit unsupported details and tell the reviewer what needs checking.`,
    link: "/studio",
  },
  {
    id: "photo", section: "Skills", title: "Higgsfield photography",
    question: "What must every product photo get right before we would use it?",
    starter: `Identify the hero product from the main reference. Use the other photos for label details, angles or styling. Write a clear title and scene with light, camera angle, surface, prop, crop and room for copy.

Preserve packaging, proportions, colors and all label text. Use scent cues without implying ingredients. Keep requested props specific to the current shoot. Check generated results against the references. Keep new work in AI Images until someone explicitly moves it.`,
    link: "/marketing/ai-images",
  },
  {
    id: "copy", section: "Skills", title: "Product copy",
    question: "Which benefits and terms are approved for the product, and what should we avoid?",
    starter: `Look up the product, size, format, scent and verified benefits. Use its customer-facing name. Write a headline, a short description and relevant detail for the destination. Keep retailer notes out of public copy.

A scent note does not establish an ingredient. Flag unsupported claims. For revisions, keep approved lines intact and show the proposed changes before applying them.`,
    link: "/products",
  },
  {
    id: "catalog", section: "Skills", title: "Catalog planning",
    question: "What makes a catalog page ready for a wholesale buyer?",
    starter: `Start with the audience and selected assortment. Draft a page order, product blocks and image list. Group by fragrance, personality or occasion as appropriate to the brand.

Check SKUs, sizes, approved images, duplicates, pack quantities and relevant prices. Flag missing details and keep wholesale terms out of consumer materials. Preserve approved pages on revision.`,
    link: "/products",
  },
  {
    id: "social", section: "Skills", title: "Social media",
    question: "Which channels, formats and calls to action should we prioritize?",
    starter: `Choose one goal and one audience for each post. Use the brand voice to draft a hook, caption, shot list or carousel, alt text and a clear next step. Match the writing to the approved asset.

Check links and offer dates. Keep drafts separate from the decision to schedule or publish. When revising, change only the requested part.`,
    link: "/marketing/social",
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
