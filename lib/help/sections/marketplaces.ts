import type { GuideEntry } from "../types";

/** Products > Marketplaces: our catalog beside the live MarketTime and Faire listings. */
export const marketplacesGuide: GuideEntry[] = [
  {
    path: "/products/marketplaces",
    title: "Marketplaces (MarketTime and Faire)",
    section: "Catalog",
    summary:
      "Every product with what FMG holds set beside its live MarketTime and Faire listings, so you can see where a price, description or minimum is out of step, and push FMG's description and prices to a listing.",
    body: `## What it's for
MarketTime and Faire each keep their own copy of every product: its name, description, prices, minimums and photos. FMG reads both sites live and sets them beside what it holds, so you can find listings that have drifted and bring them back in step.

It lives in two places inside **Products**:
- **Products > Marketplaces** (the second tab at the top of Products) is the list of every product and how it differs on each site. It only reads.
- **The Marketplaces tab on a product's own page** is where one product is compared in full and where an owner or admin pushes its description, prices and photos to a site.

Saving a product updates Sassy and Natural Inspirations straight away, because the storefronts read FMG. MarketTime and Faire change when someone pushes, and a push sends what is saved. Once a field has been pushed to a site by hand it is **live** there: later saves of that field go to the site on their own (see **Live fields** below). A field nobody has pushed is never sent, and nothing is sent on a schedule.

## On the Details tab
The fields the sites also hold are the ones on a product's **Details** tab: **Long description**, **Short description**, **Barcode** and the retail and wholesale prices. Under each, a small line says how each site's listing stands against what FMG has saved: **matches**, **different**, **missing there** or **not compared**. Sites the product isn't listed on are left out.
- The descriptions also count characters as you type, against each site's limit (MarketTime 1,000, Faire 3,000; Faire's short description 75).
- The line compares saved values, so save before reading it. **Review and push** opens the Marketplaces tab, where the preview and the push are.
- A green **Live** tag beside a site means saving that field sends it there. An amber **Live · held** tag means the last change was not sent; hover it for the reason.

## The list
- A search box, then two menus: the site (**Both sites**, **MarketTime**, **Faire**) and which products to show.
- **Refresh** reads both sites again (the page keeps a copy for five minutes). **Download** saves the differences you're looking at as a CSV, one line per field.
- One sentence under the toolbar gives the totals: how many products each site lists, how many differ from FMG, and how many differ on price.
- The table has one row per SKU with a marker for each site: **Matches**, a count like **3 differences** with the field names under it, or **Not listed**.

## Which products to show
- **Has differences** (the default): at least one field is different or missing on a site.
- **Price differences**: wholesale or retail price is different or missing.
- **Description differences**: the description or Faire's short description doesn't match.
- **Missing from a site**: on one site but not the other.
- **On a site, not in FMG**: the site lists it but FMG has no finished-good product with that number. These are usually displays, prepacks and kits.
- **Every product**.

## Reading one product
Click a row to open that product's page on its **Marketplaces** tab (or open the product from Products and click the tab). A listing the sites carry but FMG doesn't opens in a side panel, since it has no product page. Each site gets a table of fields with FMG's value beside the site's:
- **Matches**: the two agree.
- **Different**: both have a value and they disagree.
- **Missing on the site**: FMG has a value and the site has none (a price of 0 counts as none).
- **For reference**: shown but not judged. Names are always for reference, because each site words them its own way. So are photo counts, and any field FMG has no value for.

## What is compared
- **MarketTime:** description, wholesale price, retail price, minimum order and order multiple (both against our case pack), UPC, and whether it has a photo.
- **Faire:** description, short description, wholesale price, retail price, case size and minimum order (against our case pack), and photos.
- Text is compared ignoring formatting, punctuation and capitals, so only a change in wording counts.
- Faire's short description holds 75 characters. When FMG's is longer it is shown for reference with its length.
- Where one SKU sits on several Faire listings (a product and its refill), the published main listing is the one compared, and the others are named.

## Photos
A product's photos are all in one place: its **Media** tab. The top of the tab is the product's own photos, which Sassy and Natural Inspirations show as they are. Those are also the photos MarketTime and Faire are meant to show. Under them, **On MarketTime and Faire** has one box per site. Click any photo to open it full size.
- The sites keep their own copies, so they change only when an owner or admin updates them here.
- A photo already on a site can't be matched to FMG's file automatically (the sites re-save what they are given). FMG only recognises the ones it put there itself.
- Text and price pushes never touch photos, and photos are never live.

## Setting Faire's photos
The **Faire** box has two rows.
- **This product's photos** are ticked to start and will be shown first, in the order they are in. Untick one to leave it out. Under each: **On Faire** (FMG already put it there, so it is reused), **Will be added**, or **Left out**.
- **Only on Faire** are photos on the listing that FMG didn't put there. They start unticked, which means **Will be removed**. Tick one to **Keep** it; kept photos go after the product's photos. A kept photo is also saved to the product's own photos (as an "Other" photo, at the end), so the Sassy or Natural Inspirations store shows it too and it counts as one of the product's photos from then on. It is Faire's copy of the picture, which may be smaller than the original file; if you have the original, upload that to the product instead. Reload the page to see it in the product's photo grid.
- **Update Faire's photos** says what it will do (how many added and removed). Click it, then **Update Faire**. It adds the new photos and sets the order first, checks Faire shows them, and only then removes the others. It can take a minute.
- The first photo becomes Faire's main photo.
- When the listing already matches, the box says so and there is nothing to click.
- On a Faire listing that holds several products (a scent or size choice) the photos are shared, so they are shown but can't be changed from one product.

## Setting MarketTime's main image
The **MarketTime** box shows what is on MarketTime now, then the product's photos with the first one picked. Pick another if you want, click **Set MarketTime's main image**, then **Set main image**. The image it replaces is saved in FMG first.
- MarketTime's **extra images** can't be added or removed from FMG; do that on MarketTime.

## Undoing a photo change
Every change is listed under **Earlier photo changes** with **Undo**.
- Undoing a Faire update puts the earlier photos back: removed ones return from the copies FMG saved, added ones are taken off, and the order is restored.
- Undoing a MarketTime main image puts the earlier one back. If MarketTime had no image before, FMG can't remove the new one; take it off on MarketTime.
- Undo is refused if the site's photos have been changed since, so it never overwrites newer work.
- Neither site publishes image rules. FMG sends JPEG or PNG files up to 20 MB; if a site refuses a photo, its own message is shown.

## Pushing FMG to a listing
On the product's **Marketplaces** tab, click **Preview a push to MarketTime** (or Faire) under that site's table. Nothing is sent by previewing.
- The preview reads the listing that second and shows **Description**, **Wholesale price** and **Retail price**, and for MarketTime the **UPC** (FMG's barcode). Each says **Will change**, **Already matches**, **Can't be pushed** or **Nothing to push**, with the site's value beside what FMG will send.
- Tick the fields to send. Changes are ticked for you unless they carry a warning; those you tick yourself.
- **Push** sends only the ticked fields, reads the listing back, and confirms it holds FMG's values and that nothing else on the listing moved. If the read-back isn't what was expected, the push is marked **Needs a look** and says why.
- Only owners and admins can push. Everyone else who can open the page can preview.
- It only updates listings that already exist. It never creates one, and it never touches the name, the short description, minimums or photos.
- If the listing changed on the site between your preview and your push, the push stops and asks you to preview again.

## Live fields
The first time an owner or admin pushes a field to a site, that field becomes **live** for that product on that site. It is per field and per site: pushing only the description to Faire makes only that product's Faire description live.
- From then on, when anyone who can edit products saves that field (on the product page, in the Website editor, or through Sage), FMG sends it to the site straight away, reads it back and logs it as a **Live update** under **Earlier pushes to this listing**. A green or amber bar at the top of the product page says what was sent or held.
- Photos are never live. They change only when someone updates them on the Media tab.
- Changes made some other way (an import, an edit from the product list) aren't sent on their own. The Details line shows **different**; push from the Marketplaces tab.

A live change is **held**, not sent, when:
- a price would move by 40% or more;
- wholesale would end up at or above retail;
- the text is over the site's limit, or anything else the push rules block;
- someone has changed that field on the site since FMG last sent it, so FMG would be overwriting their edit;
- the site refuses the change or its read-back doesn't look right.
A held field shows **Held, not sent** with the reason on the Marketplaces tab. Fix the cause, or push it by hand after looking at the preview; a clean push by hand clears the hold.

Turning it off (owners and admins, in the push preview):
- **Turn live off** beside a live field stops that one field on that site. Pushing it by hand again turns it back on.
- **Undo** on any push or live update puts the old value back and turns live off for those fields, so the next save doesn't send the same change again.
- **Pause live updates for every product** stops all of it on both sites until someone clicks **Resume**. Pushing by hand still works while paused.

## Undoing a push
Every push is logged with the values it replaced. **Earlier pushes to this listing** sits under the preview; **Undo** writes the old values back. Undo is refused if someone has changed the field on the site since, so it never overwrites newer work.

## Each site's limits
The preview checks these before anything is sent, and shows where a value sits against the limit.
- **MarketTime description:** at most 1,000 characters, sent as one line (line breaks become spaces).
- **Faire description:** at most 3,000 characters, plain text. Paragraph breaks are kept.
- **Faire listings that hold several products** (one listing with a scent or size choice) share one description, so a single product's description can't be pushed to them. Prices still can, because Faire prices each choice separately.
- **Prices, both sites:** above $0 and no more than $10,000, and wholesale has to end up below retail. A price moving by 40% or more is allowed but flagged, because it usually means FMG's price is for a different unit (an each against a case or display).
- **Faire prices:** only listings priced once, in US dollars. A listing with prices for several regions can't be pushed yet.
- **UPC** goes to MarketTime only, and only as 8 to 14 digits; anything else in FMG's barcode field is refused until it's fixed. A barcode that differs only by leading zeros counts as matching.
- **Nothing to push** means FMG holds no value for that field, so the site's is left alone.
- These are the limits each site publishes plus our own price checks. If a site refuses a push for a reason it doesn't publish, its own message is shown, nothing changes, and the refusal is logged.

## How to
- **Fix one listing's description or price:** open the product, **Marketplaces** tab, **Preview a push**, tick the fields, **Push**.
- **Make a product's description live on Faire:** open the product, **Marketplaces** tab, **Preview a push to Faire**, tick **Description**, **Push**. It now shows **Live**.
- **Stop a field going out on its own:** **Preview a push** for that site, then **Turn live off** beside the field.
- **Take a push back:** open the product, **Marketplaces** tab, **Preview a push**, then **Undo** beside it under **Earlier pushes to this listing**.
- **Find wrong prices:** choose **Price differences**, then **Download**.
- **Check one product before a sales call:** open it from Products and click the **Marketplaces** tab.
- **See what a site is missing:** choose the site, then **Missing from a site**.`,
  },
];
