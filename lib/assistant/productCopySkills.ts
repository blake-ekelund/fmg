export type CopyBrand = "NI" | "Sassy";
export type CopyAudience = "shopper" | "wholesale";
export const copySkillId = (brand: CopyBrand, audience: CopyAudience) =>
  (brand === "NI" ? "ni" : "sassy") + "-copy-" + audience;

// These sections are deliberately plain text. The runtime checks and permissions
// stay independent of any changes made by an editor in Brain.
const start = `## Check the product first
Read the FMG product record. Match the brand, product number, package name, size, fragrance, form and current photos. Use approved product details and label wording. Check stock and price again before mentioning either.
Read the current copy for context. A claim on a website can still be wrong. A fragrance name does not prove that an ingredient is present. When sources disagree, show the difference and ask for confirmation. Never fill in a missing fact.
For a new product, ask for the package, formula, scent notes, directions and photos that apply. For several products, show one complete example and agree on the voice before doing the rest.`;

const niVoice = `## Make it sound like Natural Inspirations
Write with calm confidence. Give a sensory detail someone can picture. Use ordinary words for scent, texture and the moment of use. Skip “pamper,” “luxurious blend,” “elevate,” hype and exclamation marks.
Keep crème, Cyprès and Coconut Ambre Vanille spelled correctly. The tree is cypress. Use + in product names and “and” in sentences. Keep ingredient names lowercase in a sentence.
Use ExSeed® only for a confirmed formula containing all five seed oils. Check pomegranate, cranberry, black cumin, carrot and grape seed against the ingredient list. Never assume antioxidant comparisons.

## Keep fragrances distinct
Check the actual notes first. Think crisp and green for Agave Pear, soft and warm for Coconut Ambre Vanille, quiet woods for Cyprès and fresh herbs for Eucalyptus Rosemary Mint.
Grapefruit Bergamot can be bittersweet. Lavender Ylang can be soft and floral. Orange Ginger opens bright and turns warm. Sea Salt Citrus feels airy. These are writing ideas. Check the package name and the approved notes for this item.
Swap two descriptions. If both still work, change the opening, the moment or the specific detail. Keep repeated facts accurate.`;

const niShopper = `## Help a shopper decide
Answer three questions in order. What does it smell like? How does it feel? When would I choose it?
Start with what sets this scent or texture apart. For Orange Ginger, try “Orange peel first, then ginger, warm and a little sharp.” Tie one or two confirmed ingredients to the feel. End with a real moment or a useful comparison.

## Explain the difference
For lotion, describe everyday use by the sink. Compare it with a thicker body butter for dry elbows and knees. For hand crème, distinguish the mini and boxed sizes. Explain how a dry oil feels after a shower.
For washes, describe the rinse. For a scrub, the grain. For a balm, the places you apply it. For hair and beard care, give clear steps. Verify any use on skin, fabric or in a room.
For a candle or spa pillow, keep every safety instruction. For a set, list each confirmed item and size. Never promise burn time, results or duration without evidence.

## Build the page
Keep the package name. Give a one sentence summary, then 45 to 90 words in one or two short paragraphs. Put size first in the details. Give three or four distinct benefits, each with a simple heading and one sentence. Use one to five clear steps when supplied.
Write a scent line under 15 words. For search, use scent, form and brand in a title up to 60 characters. Write 110 to 155 characters on scent, feel and form.
For each photo you can actually see, describe what is shown in fewer than 125 characters. Mention the product once. Avoid keyword lists. Ask to see the photo if necessary.`;

const sassyVoice = `## Make it sound like Sassy+Co
Write like the funniest person in a group chat who would also drive three hours for a friend. Be specific, affectionate and deadpan. Let one good joke land. Keep facts and directions easy to follow.
Keep the character name and printed tagline exactly as supplied. Use crème, Sassy+Co and + in names and taglines. Use “and” in sentences. Skip greetings, emoji, exclamation marks, spa clichés and trendy slang.
Keep jokes about the situation. Avoid innuendo and jokes about bodies, age, income, drinking or relationships. Never make the character or the customer feel small.

## Know the characters
Queen has already decided. Bougie Babe wants the nicer version for both of you. Bestie already knows and is on your side. Glow Up did it for herself. Hot Mess is running late. Fierce Vibes has already finished the job.
Check the actual product for the scent, form and tagline. The same character can have different scents across items. Never invent a personality or tagline. Give each form its own example.
Check seasonal availability. The Love group includes Bombshell, XOXO Babe, Love You Mean It, Always Extra, Hot Mom Club and Crazy Plant Lady. Holiday includes Ho Ho Glow, Holly Dazed, Naughty + Nice, Up To Snow Good, Fa La La Fabulous and Sleigh All Day. Confirm holiday selling and shipping dates separately.`;

const sassyShopper = `## Help someone choose a gift
Open with something you could film this character doing today. For Hot Mess, “She left the house twice this morning. The second time was for her keys.” Write a fresh scene for each product.
Follow with a useful product description. Name the size, scent, feel and at most one ingredient in this paragraph. If you remove the joke, a shopper should still know what to expect. Offer two different openings when the team is choosing a direction.

## Build the page
Write a short summary and two short paragraphs totaling 35 to 70 words. Give three to five benefits, each under 16 words. Use one to three plain steps if supplied. Keep the humor out of directions. Add a one line scent description.
Explain how the hand crème feels and fits in a bag. For body butter, describe the richer texture. For lip butter, verify flavor and texture. For a gift set, list the contents and the bag separately. Check the actual lip butter in the set.
Write a distinct search title for every form. Include character, form, scent and Sassy+Co in up to 60 characters. Use 110 to 155 characters for the search description with the recipient, scent and size. “Hand cream” can appear naturally in search text. Describe only photos you have seen.`;

const buyers = `## Give the buyer a reason to stock it
Start with who picks this up and where it belongs. A gift shop may want something near the cards. A spa or salon may want a product used in a service. A boutique may group a scent or personality. A hotel shop may need something easy to pack.
Write a headline of up to 12 words and a pitch of about 60 words. Give three reasons grounded in the product, two or three places to display it and a line a new employee can say in one breath.
For a catalog, give a shorter version with verified ordering details. For a collection, explain the assortment and which items to start with. Avoid repeating a paragraph for each item.

## Check every order detail
Verify each item number, barcode, size, suggested retail price, minimum, case pack and availability in FMG. Keep case size, order minimum and opening order separate. Never copy general trade terms onto a specific item without checking.
For prepacks, list quantities by item. Separate free testers, sample packets and displays. Verify the display dimensions and contents before promising them. For a set, confirm each component and its size or flavor.
Keep private wholesale prices out of website text, marketplace listings, shelf cards and shared drafts. Only put a verified trade price on a separately requested private sheet for an authorized buyer. Never promise a margin, reorder rate, territory, return policy or sell through.

## Write for the destination
Give Faire and MarketTime their own listings. Lead with searchable facts. Write a clear title of up to 60 characters, a plain description and short bullets. If relevant, use the correct product name and work “hand cream” into the description naturally. Leave trade prices, minimums and terms in the order fields.
Write the shelf card for a shopper. Keep it to 15 words or fewer, without prices or sales claims. Keep the staff line separate. Keep internal notes private.`;

const niBuyer = `## Talk shop with a retail buyer
Sound like an experienced rep who respects the buyer’s time. Lead with scent, form and the space it could fill. Suggest a matching product or a tester only when available. Use numerals for order quantities.
For an Orange Ginger lotion, suggest pairing it with the matching wash beside the hand towels. A staff line could be “It smells like peeling an orange, then the ginger shows up.”
Lead the shelf card with scent. For example, “Orange peel and warm ginger. A light lotion to keep by the sink.”`;

const sassyBuyer = `## Talk shop with a retail buyer
Let the buyer smile once and see the gift idea immediately. Give at least two useful facts for each joke. Keep order details plain. Never joke about the buyer, the store or its customers.
For the Everyday assortment, try “Six women your customers already know.” Suggest a real display, such as tubes by the register with names facing out. A staff member could ask “Okay, which one is your sister?”
For a gift set, explain what comes in the bag and what is ready to give. For a shelf card, use one line that brings a friend to mind. Let the marketplace listing focus on the product.`;

const safety = `## Check claims and instructions
Stick to supported statements about appearance, scent and feel. Skip promises about healing, infection, inflammation, pain, sleep, skin repair or changes to how skin works. Do not imply those benefits through an ingredient story.
Use only verified ingredients, directions and benefits. Preserve warnings and approved label language word for word. Never rewrite Drug Facts. If details are missing or conflict, flag them before approval.
Ask for a source for best sellers, awards, test results, percentages, reviews, origin, vegan, cruelty free or other certification claims. Check the product, audience and date range. Never invent praise.`;

const finish = `## Review with the team
Show the current and proposed wording for each requested destination. Explain what changed in a few lines. Identify any removed claims and anything that needs confirmation. Leave unchanged fields alone.
For an audit, list repeated problems first, then affected product numbers and suggested corrections. Check for duplicate phrasing, mixed scents, missing directions and inconsistent claims. Keep the audit read only.
Prepare a draft for review. A person must approve the wording for each destination before it is used. Saving a skill never publishes a product.`;

export function productCopyGuide(brand: CopyBrand, audience: CopyAudience) {
  const ni = brand === "NI";
  return [
    start, ni ? niVoice : sassyVoice,
    audience === "shopper" ? (ni ? niShopper : sassyShopper) : [ni ? niBuyer : sassyBuyer, buyers].join("\n\n"),
    safety,
    ni ? "Check scented products carefully before mentioning sensitive skin. Require evidence for hypoallergenic, petrochemical free and antioxidant comparisons. Keep heating limits, candle instructions and eye warnings intact."
       : "Do not call lip butter or a gift set containing it vegan. Verify every component. Use SPF 30 only in the confirmed product name. Keep sun claims and jokes out. Check the approved label for active ingredients and directions.",
    finish,
  ].join("\n\n");
}


// Chat projects have one copy field. Pick its audience from the creative brief.
export function projectCopyAudience(brief:string):CopyAudience{
  return /\b(wholesale|b2b|retail(?:er| buyers?)s?|faire|markettime|line sheets?|shelf cards?|trade buyers?)\b/i.test(brief)?"wholesale":"shopper";
}
