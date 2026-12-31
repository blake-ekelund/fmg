import { cast } from "./sassySkill";

const ni=`## How the post should feel
Help a shopper pause and save a useful detail. Try a familiar moment at the sink, a scent comparison, an overlooked step or a small gift.
Describe how skin looks or feels. Give the reader one small next step, such as saving a routine or finding the featured scent.

## Instagram and Facebook
For Instagram, write one to five short lines. Aim for fewer than 600 characters. Add three to five specific hashtags and leave out links.
For Facebook, write two to five sentences as if chatting with a neighbor. Use one hashtag at most. Add one verified product or collection link at the end when useful.
Use crème, Cyprès, Coconut Ambre Vanille and ExSeed®. Use + only in product names. Skip exclamation marks. Check ingredients on the actual item.

## Photos and movement
Prefer one excellent real photo. Use a series for steps, comparisons, a reveal or an ingredient story. Choose soft window light, stone, linen, oak and a touch of color.
Match the scene to the scent. Try sand and lemon for Sea Salt Citrus, morning sun for Orange Ginger or dusk for Lavender Ylang.
Use steam for Eucalyptus Rosemary Mint, blush for Grapefruit Bergamot, cream linen for Coconut Ambre Vanille, cool shade for Agave Pear and dark wood for Cyprès.
For a reel, show a pour, steam rising or light crossing a room.`;

const sassy=`## How the post should feel
Choose one familiar habit she will recognize in a friend. Let the image set up the joke and the caption finish it, or reverse the order. Cut the second-best line.
Keep the humor affectionate. Leave out jokes about bodies, age, income and relationships. Skip trendy slang, innuendo and spa language.

## Instagram and Facebook
For Instagram, write one or two short lines under 300 characters. Add three to five simple topic hashtags. Leave out links.
For Facebook, tell the story in two to four sentences without hashtags. Use one verified product or quiz link at the end when it helps.
Use one exclamation at most. Save emoji for a chat. Never call lip butter or a set containing it vegan. Check the Sassy+Co accounts before publishing.

## Photos and movement
Try one bold line of type, a short character exchange or a real product photo. Keep fictional chats separate from product endorsements.
Use three to seven slides for a joke that builds. Put the best line second to last and give the ending a quieter beat.
Choose hard light, a crisp shadow, hot pink and one contrasting color. Add words in Studio. For a reel, use a visual surprise or a comic pause.`;

const shared=`## Plan the post
Choose one audience and one goal. Write fresh copy from the brief. Avoid recycling older posts.
Share the same visuals across both channels with a different caption for each. Keep the first Instagram line under 125 characters. Avoid engagement bait and em dashes.
Match the words to the approved photo. Check offer dates, terms, prices, stock, product names and links. Describe each image and include any words shown on it.

## Check the visuals
Keep important details away from the edges. Review the crop at phone size. Compare the packaging and label to a real product photo at full size.
For Higgsfield, start with a real reference and explain the number of images needed. Avoid generated hands, extra text and invented products.
Flag any generated or substantially edited image for disclosure on both platforms. If unsure, ask for a photo check.
Plan a vertical reel in one to four shots lasting 6 to 15 seconds in total. It should work with the sound off. Approve a still before adding motion.`;

export function socialGuide(brand:"NI"|"Sassy"){
  return [brand==="NI"?ni:sassy,brand==="Sassy" && cast,shared].filter(Boolean).join("\n\n");
}
export const socialSkill=`STUDIO SOCIAL · NI or Sassy+Co
Use studio to create new posts, carousels and reel storyboards. Use the matching Brain skill. Start fresh. Use studio products and find_images for verified FMG assets. Never invent offers, popularity, results, testimonials, characters, SKUs or URLs. No medical claims or fake transformations.
Save one design with kind social, brand, name, private brief, socialMode feed or reel, copy (Instagram including hashtags), facebook (distinct Facebook caption) and blocks last. One slide per frame with layout photo, cover, product, text, quote or cta. Use text for headline, kicker for speaker, detail, label, tone light, tint or dark, image, literal alt, origin original only with proof, ai for generated or meaningfully edited imagery, unknown if unsure. One slide is a single post, multiple a carousel at 1080×1350. Reels are storyboards only. Keep shot timing and camera direction in brief. No copyrighted music. Flag review needs and AI disclosure. Never spend credits, approve, schedule or publish.`;
