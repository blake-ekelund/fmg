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

Saving a product updates Sassy and Natural Inspirations straight away, because the storefronts read FMG. MarketTime and Faire change only when someone pushes, and a push sends what is saved. Nothing is pushed on a schedule or by saving.

## On the Details tab
The fields the sites also hold are the ones on a product's **Details** tab: **Long description**, **Short description**, **Barcode** and the retail and wholesale prices. Under each, a small line says how each site's listing stands against what FMG has saved: **matches**, **different**, **missing there** or **not compared**. Sites the product isn't listed on are left out.
- The descriptions also count characters as you type, against each site's limit (MarketTime 1,000, Faire 3,000; Faire's short description 75).
- The line compares saved values, so save before reading it, and it only reports. **Review and push** opens the Marketplaces tab, where the preview and the push are.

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
A product's photos are all in one place: its **Media** tab. The top of the tab is the product's own photos, which Sassy and Natural Inspirations show as they are. Under it, **On MarketTime and Faire** shows those photos again, then the images each site's listing shows now. Click any photo to open it full size.
- The sites keep their own copies of every image, so a photo in FMG and the same picture on a site can't be matched automatically. Compare them by eye.
- **MarketTime** holds one main image and up to 6 extra ones.
- **Faire** shows the first photo as the main one. On a listing that holds several products (a scent or size choice), the photos are shared by all of them.
- Text and price pushes never touch photos.

## Pushing a photo
On the **Media** tab, under **On MarketTime and Faire**, owners and admins see two small buttons under each of the product's photos, for the sites it is listed on. Click one, then confirm.
- **MarketTime main** makes that photo the listing's main image. The image it replaces is saved in FMG first.
- **Add to Faire** adds that photo to the end of the Faire listing's photos. Nothing already there is moved or removed.
- Each push is read back from the site and listed under **Earlier photo pushes**, where **Undo** reverses it: MarketTime gets its earlier main image back, and Faire has the added photo taken off.
- Undo is refused if the site's image has been changed since, so it never overwrites newer work.

What it doesn't do, on purpose:
- It never deletes or reorders a photo that FMG didn't add.
- **MarketTime extra images** aren't offered. MarketTime accepted one in testing and never showed it.
- **Faire listings that hold several products** share one set of photos, so a single product's photo isn't added to them from here.
- If MarketTime had no image before a push, undo can't remove the new one; take it off on MarketTime.
- Neither site publishes image rules. FMG sends JPEG or PNG files up to 20 MB; if a site refuses a photo, its own message is shown and nothing changes.

## Pushing FMG to a listing
On the product's **Marketplaces** tab, click **Preview a push to MarketTime** (or Faire) under that site's table. Nothing is sent by previewing.
- The preview reads the listing that second and shows **Description**, **Wholesale price** and **Retail price**, and for MarketTime the **UPC** (FMG's barcode). Each says **Will change**, **Already matches**, **Can't be pushed** or **Nothing to push**, with the site's value beside what FMG will send.
- Tick the fields to send. Changes are ticked for you unless they carry a warning; those you tick yourself.
- **Push** sends only the ticked fields, reads the listing back, and confirms it holds FMG's values and that nothing else on the listing moved. If the read-back isn't what was expected, the push is marked **Needs a look** and says why.
- Only owners and admins can push. Everyone else who can open the page can preview.
- It only updates listings that already exist. It never creates one, and it never touches the name, the short description, minimums or photos.
- If the listing changed on the site between your preview and your push, the push stops and asks you to preview again.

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
- **Take a push back:** open the product, **Marketplaces** tab, **Preview a push**, then **Undo** beside it under **Earlier pushes to this listing**.
- **Find wrong prices:** choose **Price differences**, then **Download**.
- **Check one product before a sales call:** open it from Products and click the **Marketplaces** tab.
- **See what a site is missing:** choose the site, then **Missing from a site**.`,
  },
];
