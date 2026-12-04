import type { GuideEntry } from "../types";

/** Marketplace Listings: our catalog beside the live MarketTime and Faire listings. */
export const marketplacesGuide: GuideEntry[] = [
  {
    path: "/products/marketplaces",
    title: "Marketplace Listings",
    section: "Catalog",
    summary:
      "Every product with what FMG holds set beside its live MarketTime and Faire listings, so you can see where a price, description or minimum is out of step.",
    body: `## What it's for
MarketTime and Faire each keep their own copy of every product: its name, description, prices, minimums and photos. This page reads both sites live and sets them beside what FMG holds, so you can find listings that have drifted. It only reads. Nothing here changes a listing; fixes are still made on MarketTime or Faire for now.

## The page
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
Click a row to open it. Each site gets a table of fields with FMG's value beside the site's:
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

## How to
- **Find wrong prices:** choose **Price differences**, then **Download**.
- **Check one product before a sales call:** search its SKU and click the row.
- **See what a site is missing:** choose the site, then **Missing from a site**.`,
  },
];
