// FMG's NI and Sassy artwork packs, adapted for the portal's editable Brain.
// The source kits also include offline scripts. None run as part of a brief.
const ni=`## Start with a real label
Find the current product, its packaging and its intended crop. Check for an existing Natural Inspirations photo first. Describe the picture in one sentence about the light and why the product is there. For example, early sun reaches the windowsill before anyone is up.

Keep the actual package and label. For a new setting, plan an empty scene for a real pack shot, with matching light, contact shadows and focus. Check glass and cutout edges. Pale surfaces suit transparent bottles. A designer must assemble a composite when the tool cannot. For water, fabric or a different angle, get a real photo from that angle. Never redraw the product. Start from a sharp original, ideally at least 1,000 pixels.

## Light, materials and space
Use soft window light from one side. Give shadows a long, gentle fall. Choose honed stone, linen, weathered oak, marble or clear water. Leave at least one third of the image calm and empty. Let the fragrance supply the color. One small sign of life is enough, such as a folded towel or the damp ring left by a glass.

Use a single scent cue. Avoid hands, faces as subjects, splashes, floating packs, glitter, neon and retouched skin. Never imply an ingredient or a result through a prop. Write the scene in two or three plain sentences under 60 words. Place each object and describe what is present.

## Scent direction
Sea Salt Citrus — sand and sea-glass blue, a cut lemon or pale linen. Skip beach props.
Orange Ginger — early sun, one whole orange or a stone sill. Skip juice and piles of slices.
Lavender Ylang — grey-violet dusk, dried stems or dark wood. Avoid purple lighting.
Eucalyptus Rosemary Mint — cool morning steam, marble or a few leaves.
Grapefruit Bergamot — daylight and blush, half a grapefruit or a glass. Avoid cocktail styling.
Coconut Ambre Vanille — amber evening light, cream wool or candlelight. Skip tropical props.
Agave Pear — cool shade, pale green, one pear or a ceramic bowl. Avoid desert settings.
Cyprès — low light on dark wood with one evergreen sprig. Avoid hunting lodge styling.

## Groups and gifts
Use real labels for groups. Keep names visible and check the count. Pair complementary products such as wash and lotion. For three, use a triangle with the hero closest to the viewer and the tallest item slightly off center. Add a clear gap or a deliberate overlap. For five, try two behind three. Use an evenly spaced row for a full range in a banner. Verify relative size before a scale-sensitive layout. The kit's proportions are estimates.

Show only what the customer receives. Include the box when the set is boxed. Never add extra products beside a set.

## Crop and movement
Keep the product in one third of a banner with room for words. For email, protect the outer tenth. For a story keep the top and bottom fifth clear. Keep feed details inside the center square. Use separate stills for vertical and wide motion.

Start with a still for approval. Open on light or texture. Move one element such as steam while the bottle stays still. Keep light consistent. End with a readable, stationary label for two seconds. For a Studio reel plan three or four shots in 8 to 15 seconds, suitable for silent viewing.

## Proof before use
Compare every label with the real pack at full size. Check the scent, accents, NI square, small print, ounces, cap, color and proportions. Reject even one wrong letter. Confirm what was actually inspected. When the photo cannot be viewed, request a human check.`;

const sassy=`## Start with the attitude
Name the one joke or attitude. For example, Hot Mess arrives late and knocks everyone over. When the picture needs no joke, use a single tube, two colors and one hard shadow. Check that the name reads at phone size and that the concept works without a caption.

Try a real product photo on a bold color set first. For movement, plan stop-motion with real cutouts. Use a generated empty set and the real tube only when a prop or scene adds something. A product-free scene may show the joke she left behind. A fully generated tube is a last resort for something like being caught in ice. Never imply that a tool assembled a composite or animated it without an actual result.

## Check current packaging
Confirm which logo ships before using the Love line, body butters, gift bags or Sleigh All Day. Some older photographs show the sister brand. Use verified current reference photos. If packaging is uncertain, ask before choosing the asset.

Keep lip butter away from beach, pool and sun scenes. Do not imply sun protection or assume an SPF claim for holiday mint products. Avoid invented characters, claims, customer stories and endorsements.

## Light and composition
Use hard light, loud color and one crisp shadow. Choose two contrasting colors. Make the tube stand out against the background. Let a hero tube fill half to two thirds of the height. Center it or give it a deliberately awkward tilt. Try a solid floor, checks, split colors, stripes or a burst.

Use one prop at most, and make it the joke. Leave out people, faces, hands, readable prop text, famous characters, other brands, spa props, flowers, linen and soft lighting. Keep the humor affectionate. Avoid jokes about bodies, age, alcohol or sex. Describe the prop and its exact location in two short sentences under 50 words.

## Characters and color pairs
Queen — yellow and pink, a tiny throne or blank receipts.
Bougie Babe — pink and blush, pearls, a perfect ice cube or a silver tray.
Bestie — lime and pink, a friendship bracelet or a phone face down.
Glow Up — lilac and purple, a disco ball or tiny spotlight.
Hot Mess — yellow and pink, a tangled charger or one earring.
Fierce Vibes — sky blue and red, a stopwatch or empty coffee cup.

For Ho Ho Glow use blush and red, Holly Dazed yellow and red, Naughty + Nice lime and red, Up To Snow Good sky and white, Fa La La Fabulous lilac and purple, Sleigh All Day pink and red.
For Hot Mom Club use orange and yellow, Always Extra teal and red, XOXO Babe blush and pink, Love You Mean It sky and lime, Bombshell teal and pink, Crazy Plant Lady pink and orange.

## Single products and groups
Use a front view for one tube, lip butters or a standing lineup. Use an overhead flat lay for jars, groups and gift sets. Vary angles by 3 to 15 degrees. Try two rows of three with Hot Mess out of line or two friends leaning together over split colors. Keep all names readable and verify relative size. The kit's heights are estimates.

Show a gift bag as photographed, alone. Adding loose products suggests they are included.

## Motion and proof
For a 6 to 15 second Studio reel plan one to four shots. Start with the situation already visible. Establish a rhythm, pause a second, break the pattern once, then hold still for at least 1.5 seconds so the name reads. Aim for a joke that works in silence. Approve the still before animating. If the tube moves, compare the start, middle and end.

Read the character name, SASSY+CO, tagline, scent, ounces and cap against the real package. Reject even one wrong letter. When you cannot inspect a photo, request a human check.`;

const shared=`## Credits and handoff
Plan the artwork without spending credits. Before paid work, show the proposed scene and number of outputs. Use the portal’s explicit approval for that batch only. Start with one still when possible. Stop if credits are unavailable. Reconsider the concept after three unsuccessful rounds.

Keep new generated work in AI Images. Identify real and generated elements and retain AI disclosure. Leave prices, headlines and extra logos to the designer. Keep the main shop pack shot real. Hand the visual to the brand’s Social skill for captions. Never publish or replace a storefront image from this skill.`;

export const artworkGuide=(brand:"NI"|"Sassy")=>(brand==="NI"?ni:sassy)+"\n\n"+shared;

// A named brand wins over stale history. Never infer the brand from examples
// in a previous assistant response.
export function artworkFor(history:{role:string;content:string}[],social:boolean){
  const latest=history.filter(m=>m.role==="user").at(-1);
  if(!social && !/\b(?:artwork|photo(?:s|graphy)?|images?|higgsfield|visuals?|banner|product video|stop.motion)\b/i.test(latest?.content??""))return;
  return requestedBrand(history);
}

export function requestedBrand(history:{role:string;content:string}[]){
  const recent=history.filter(m=>m.role==="user").slice(-5).reverse();
  for(const {content} of recent){
    const ni=/\b(?:ni|natural inspirations)\b/i.test(content);
    const other=/\bsassy\b/i.test(content);
    if(ni&&other || /\bboth brands\b/i.test(content))return "both" as const;
    if(ni)return "NI" as const;
    if(other)return "Sassy" as const;
  }
}
