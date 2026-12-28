import type { GuideEntry } from "../types";

/**
 * User guide: Catalog (Products, Inventory), Sales Analysis
 * (All / Wholesale / D2C) and the Team pages (Rep Directory, rep detail,
 * rep analysis, Sales Hub, Rep Portal Preview).
 */
export const catalogSalesGuide: GuideEntry[] = [
  /* ───────────────────────────── Products list ───────────────────────────── */
  {
    path: "/products",
    title: "Products",
    section: "Catalog",
    summary:
      "The master list of every SKU, with filters for status, sales trend and missing media, and the place to create a new product.",
    body: `## What it's for
Products is the catalog: one row per SKU for both brands (Natural Inspirations and Sassy). Click any row to open that product's own page, where you edit its details, pricing, copy, photos and storefront publishing. Visible to owner, admin, full-access users and operations.

## What's on the page
- **Search box** ("Search SKU, name, fragrance…") — matches SKU, name, fragrance or part type.
- **Status dropdown** — **Current**, **Archived** or **All**, each with a count. "Current" means the product is included in the forecast; "Archived" means it isn't.
- **Trend dropdown** ("All trends") — tick one or more of **Growing**, **New**, **Stable**, **Declining**. Leaving all unticked shows every trend.
- **Needs media dropdown** — tick the kinds of media a product must be *missing*: **Copy**, **Front**, **Benefits**, **Lifestyle**, **Ingredients / Back**, **Fragrance**, **Other**, or **Missing anything** to tick them all. **Clear** turns the filter off.
- **Excel template** button (top right): downloads the file to fill in when you're adding several products.
- **New product** button (top right): adds one product by hand.
- **Checkboxes** on each row: tick products to act on several at once (Shift-click ticks a range; the box in the header ticks the page). A bar appears with **Copy…**, **Publish / take down…**, **Download details**, **Archive**, **Restore** and **Delete…**. Right-click a row for the same actions.
- **Table columns**: SKU, Name, Brand, Fragrance, Size, Type, Trend, Media, Forecast. Click any column header to sort; click again to reverse.
- The counts in every dropdown reflect your other active filters, so they tell you how many rows you'd see if you picked that option.
- The brand switch in the top bar (**All / NI / Sassy**) also filters this list.
- **Pages** — the table shows 50 products at a time. **Previous** and **Next** under the table move between pages; changing a filter, the search or the sort goes back to page 1. Opening a product and coming back returns you to the page you were on.

## How to…
### Update many products at once from a spreadsheet, photo or PDF
1. Open **Ask Sage** (bottom right), click the paperclip and attach the file: an Excel or CSV spreadsheet, a photo, or a PDF.
2. Say what it is, e.g. "here are the new weights and UPCs". Sage reads the columns and matches each line to a product by part number (SKU), UPC or name.
3. Sage shows a card with the counts: how many will change, how many are new, how many already match, and any lines it wasn't sure about. Answer its questions about the unsure lines.
4. Click **Review file** to download a spreadsheet showing what's on file beside the new value for every line. To fix something, change it in the "(new)" column (or put No under **Apply?** to leave a line out) and attach the file back to Sage.
5. Click **Apply N changes**. Nothing changes before that click.
6. Changed your mind? Click **Undo this import** on the card, or ask Sage to "undo my last import". Undo leaves alone anything someone edited after the import. Before anything changes, Sage saves a full copy of every record the import will touch; click **Backup from before** on the card to download it. If Undo isn't enough, **Restore from backup** puts every record from that import back exactly as it was, including anything edited since.

Good to know: a blank cell never erases what's on file. It can change UPC, weight, subtitle, category, country of origin, HS code and the storefront copy (descriptions, benefits, ingredients, how to use). It cannot change prices, stock or costs. To add products, use the new product template below. Customer care can view products but not import changes. Lists read from a photo or PDF are less sure than a spreadsheet, so check the review file first.

### Copy products to new SKUs
1. Right-click a product and choose **Copy…**, or tick several and click **Copy…** in the bar.
2. Type the **New SKU** and **New UPC** for each. For a whole line, use **Change the start of each SKU from … to …** and click **Fill in**. You can also paste a column from Excel.
3. Tick **Copy the photos too** if the packaging is the same, then click **Create**. Any line that can't be done says why, and the rest go ahead. Copies start unpublished.

### Put products on your store, MarketTime or Faire
1. Tick the products (up to 50) and click **Publish / take down…**, or open one product's **Marketplaces** tab and use **Where it's live**.
2. Choose the places and click **Review**. You see what each site will get. Anything missing is in red and that line is skipped; fix it on the product page and come back.
3. To stage new MarketTime items, tick **Create new listings hidden**. A deleted item is restored with its existing number and stays hidden for another review. Confirm any missing stock count before making an item available without a limit.
4. Faire saves a draft by default. For a new listing with stock, you can allow Faire to publish immediately during creation. For an existing draft, review the ID and use the same listing. FMG fills an empty set of photos. Finish publishing or change visibility in Faire.
5. Click **Make N changes** and keep the window open until it finishes. If verification is pending, refresh the review to find the original listing. Do not make another copy.

Only owners and admins can change marketplace listings. Taking a MarketTime listing down hides it. A new Faire listing starts without reviews.

### Download every detail of some products
Tick them and click **Download details**, or ask Sage, e.g. "a sheet with all the details for 100-00 and 102-00". The file has every field, including descriptions, benefits, ingredients and how to use. Edit the text, UPC or weight and attach it to Sage to update the products. Prices and stock settings in it are for reference only.

### Find a product
1. Type part of the SKU, name or fragrance in the search box.
2. Narrow further with the Status, Trend or Needs media dropdowns.
3. Click the row to open the product page.

### Add several products from Excel
1. Click **Excel template**, or ask Sage for "the new product template".
2. Fill one row per product. **Part number** is always needed. Then either put a product in **Copy from**, or fill in **Brand** and **Form / format** (and **Product name** for Sassy). Anything you leave blank on a row with Copy from comes from that product.
3. Open **Ask Sage**, attach the file and say "add these products".
4. Check the card: how many will be added, and any line that can't be done and why (a part number or UPC already in use, a mistyped UPC). **Review file** shows every value.
5. Click **Apply**. The new products start unpublished; set **Published on** on each product page when it's ready.

### Copy old product codes to new ones
Tell Sage the pairs, e.g. "copy 100-00-02 to 102-00-02 and 100-00-04 to 102-00-04, the UPCs are …". Codes that don't exist yet are added, unpublished. Codes that do exist have their blank details filled in; say "replace" if the copy should overwrite what's there. Sage names any line it can't do and goes ahead with the rest. Nothing is saved until you click **Apply** on the card.

Good to know: a copy never brings the UPC, stock, cost, demand or reviews. Photos come only if you ask. If the new product is a different scent, its collection and fragrance notes are left out, and you should check the descriptions. **Undo** removes the products it added, except any you've since edited or put on sale. Products are added in the portal only; Fishbowl and GS1 are still set up separately.

### Add a new product
1. Click **New product**.
2. Enter the **SKU** — it must be unique and is used everywhere, so pick carefully.
3. For Sassy, enter the **Product name** (e.g. "Bougie Babe"); for both brands enter the **Form / format** (e.g. "Hand + Body Lotion 8oz"). The modal shows the resulting display name.
4. Pick the **Brand** (NI or Sassy). It defaults to the brand selected in the top bar, or NI when "All" is selected.
5. Click **Create product**. You're taken straight to the new product's page to fill in fragrance, size, pricing, copy and photos.

### Find products that still need photos or copy
1. Open **Needs media** and tick the missing items you care about (e.g. Front + Lifestyle), or **Missing anything**.
2. The list shows products missing *any* of the ticked items. The **Media** column shows **Complete**, **Missing**, or what's lacking (e.g. "Copy + Photos"); hover it to see which photo types are missing.

### Archive or restore a product
1. Right-click the product (or tick several) and choose **Archive**, or click the icon in its **Forecast** column (a green box = in forecast; a grey archive box = archived).
2. Check where it's listed and click **Archive**. It comes off our stores and out of the forecast, becomes unavailable on MarketTime, and goes out of stock on Faire. If a site doesn't take it, the line says so and you can try again.
3. To bring it back, choose **Restore**. Faire gets its stock count back at the next sync (displays and kits have no count, so set those in Faire). To put it back on our stores and MarketTime, use **Publish / take down…**.

For a product archived earlier that is still selling somewhere, right-click it and choose **Turn off on MarketTime / Faire**.

### Delete a product
Archive is the safer choice, because it can be restored. To delete for good (owners and admins only):
1. Right-click the product, or tick up to 50, and choose **Delete…**. There is also a **Delete** box at the bottom of the product's own page.
2. Check the listings shown, type DELETE and confirm. Its MarketTime and Faire listings go first, with their reviews, then the product. If a listing can't be deleted, the product stays so you can try again.

A product used in a bundle can't be deleted until you take it out of the bundle. Fishbowl, past orders, sales history and the photo files are not touched.

## Good to know
- **Trend** compares units sold in the last 90 days with the 90 days before: Growing = up 10% or more, Declining = down 10% or more, Stable = in between, New = sales only in the last ~6 months. A dash means no recent sales. Sales figures come from Fishbowl.
- Your filters and sort are kept in the address bar, so opening a product and pressing Back returns you to the same filtered list.
- A duplicate SKU is rejected with "SKU … already exists".`,
  },

  /* ──────────────────────────── Product detail ───────────────────────────── */
  {
    path: "/products/[part]",
    title: "Product page",
    section: "Catalog",
    summary:
      "Edit one product: details, pricing, marketing copy, storefront publishing and stock flag, inventory rules, sales history and photos — changes save automatically.",
    body: `## What it's for
This is everything about a single SKU. It is where you edit product descriptions and other copy that appears on the storefronts and retailer line sheets, set prices, publish to D2C/Wholesale, manage photos, and check its inventory forecast and sales.

## What's on the page
- Top bar: **Back to products**, and previous/next arrows that step through current (non-archived) products alphabetically, with a "3 / 120"-style position counter.
- Header: product name, SKU and a trend badge (Growing / New / Stable / Declining).
- Five tabs, each with a small status badge where it helps: **Details** (shows D2C / Wholesale / Both when published), **Inventory** (Healthy / Review / At Risk), **BOM**, **Sales** (trend), **Media** (Complete or "N missing").
- A **Delete this product** box at the bottom of every tab.

## Saving
Changes **save automatically** when you finish an input: leave a text field (or press Enter), pick from a dropdown, or click a toggle/option. Nothing saves on each keystroke. A small "Saving…" then "Saved" message appears bottom-right. There is no Save button for normal products.

## Details tab
- **Product** card: **Brand**, **Collection** (Sassy: Love/Everyday/Holiday; NI: one per fragrance line), **Product type** (Finished good / Component), **Product name** (Sassy only), **Form / format**, **Fragrance** (multi-select — pick several for a gift set, or type a new name and press Enter), **Is this a tester?** (NI only), **SKU / Part #** (locked), **Barcode (UPC / EAN)**, **Size**. The display name the storefronts show is rebuilt automatically from name + form (+ tester).
- Header buttons on the Product card:
  - **"N in stock"** — on-hand from the latest inventory snapshot. Click it to choose **In stock** or **Out of stock** ("Still shown, but buying is disabled").
  - **Published on** — tick **D2C** (the brand's website) and/or **Wholesale** (approved stockists). Untick both to keep it as a draft.
- **Pricing & quantity**: Retail (D2C) **Price** and optional **Compare-at** (shows "−X% off"); Wholesale **Price**, **Case pack** (units) and **Min. order** (cases). The Summary shows case total and the retailer margin, flagged "low" under 40%. Prices can be filled in even when that channel isn't selling yet.
- **Marketing copy**: a banner lists missing copy. Fields: **Infused with**, **Category path**, **Fragrance notes** (Top / Mid / Dry; **Copy from product…** beside them brings the notes over from another product: search by part number or name, check the notes shown, then confirm — it asks before replacing notes already there), **Short description** (keep under 160 characters — it's also the Google snippet), **Long description**, **Benefits** (use the bulleted-list button, one per line), **Ingredients**, **How to use**, **Retailer notes** (internal and line sheets only — never on the storefronts). The longer fields have Bold, Italic, Bulleted list and Numbered list buttons.
- **Product page colors**: Background, Headline, Body copy, Accent, Buy button, with a live preview. **Clear** falls back to the storefront's default palette.
- **Shipping & customs**: Weight (oz), Country of origin, HS code.

## How to…
### Make a new product from this one
1. Click **Duplicate** under the product's name.
2. Type the **New part number**, and the **UPC** if you have it. Everything else is filled in from this product; change what's different.
3. Tick **Copy the photos too** if the packaging is the same.
4. Click **Create product**. The new product opens, unpublished.

### Edit a product description
1. Open the product, stay on **Details**.
2. Scroll to **Marketing copy** and edit **Short description** or **Long description**.
3. Click outside the field — it saves automatically.

### Publish a product to the website or wholesale
1. On **Details**, click **Published on** in the Product card.
2. Tick **D2C** and/or **Wholesale**. It saves as soon as you click.

### Mark a product out of stock
1. Click the green/red **"… in stock"** button and choose **Out of stock**. Shoppers still see it but can't buy it.

### Add or reorder photos (Media tab)
1. Open **Media**. The pills (**All photos**, Front, Benefits, Lifestyle, Ingredients, Fragrance, Other) filter the grid and show counts; amber pills are required types with no photo yet ("Still needed: …").
2. Choose **Tag as**, then click **Add photos** and pick **Upload new photos** (files from your computer) or **Browse the Image Library** (a picture FMG already has). You can also drag image files onto the grid.
3. In **All photos**, drag photos to reorder — the photo marked **First** leads the storefront gallery.
4. Change a photo's type with the dropdown under it, or click the photo to edit **Title**, **Photo type**, **Tags**, **Alt text** and **Description**, then **Save changes** (this pop-up needs the Save click). **Copy link** / **Open full size** are there too.

### Adjust inventory rules (Inventory tab)
1. Edit **Min Qty**, **Max Qty**, **Lead Time (mo)** and **Avg Monthly Demand**.
2. The **12-Month Projection** chart and table update; months below Min are amber, below zero red.
3. **Include in Forecast** off = archived: removed from forecasting and taken off the storefronts.

### Check what a product is made of (BOM tab)
The **BOM** tab shows the product's bill of materials from Fishbowl (read-only):
- **Can build now** (and **Incl. on order**): how many units the components on hand could make, and which component runs out first (the **bottleneck**, highlighted amber).
- **Material cost / unit**: rolled up from each component's last vendor price (Fishbowl average cost when there's no vendor price).
- Per component: quantity per unit (converted when the BOM uses a different unit, e.g. "1 6thb = 0.167 bx" for a shipper per 6), **On hand** (hover for stock by location: Kapra, FMG, Point B…; Amazon stock isn't counted), **On order** (hover for the open POs), **Covers** (finished units that component alone could supply), cost, and **Shared with** — click it to list every other product that uses the same component.
- A component that's itself made from a BOM (e.g. the lotion inside a tester) links to its own product page.
- **Plan a purchase** opens Purchasing focused on this product.

## Good to know
- **Sales** tab: last 12 months of revenue, units and average price from Fishbowl, plus TTM totals. Read-only.
- If Avg Monthly Demand is 0, the page pre-fills it from the last 3 months of sales, and Lead Time defaults to 3 months; these save with your next edit.
- Archived products always stay draft — un-archive before publishing.
- **Delete** → **Confirm Delete** permanently removes the product and cannot be undone. Consider archiving instead.
- **Who can use it** (in a photo's pop-up): **Our team + reps** lets sales reps see and download the photo in the rep portal's Brand Assets; **Our team only** keeps it off the rep portal and puts a **Team only** badge on the photo. Every photo starts as shared with reps. It applies to the picture, so a photo used on several products is hidden for all of them. It does not change the store's product page or the Faire and MarketTime listings.
- **Replace photo** (in a photo's pop-up, under the picture) swaps in a new file and keeps the title, photo type, tags, alt text, description and its place in the order, so nothing needs retyping. A fragrance photo shared across products is replaced on all of them.
- Removing a photo (the **×** on it, or **Remove from product** in its pop-up) only takes it off this product. The image stays in the **Image Library**, which is the only place an image is deleted.`,
  },

  /* ───────────────────────────── Inventory ───────────────────────────────── */
  {
    path: "/inventory",
    title: "Inventory",
    section: "Catalog",
    summary:
      "Inventory forecast for every current product: Point B available stock (hover for Fishbowl's count and the variance), on order, average monthly demand and projected stock for the next 12 months, colour-coded by risk.",
    body: `## What it's for
Shows whether each current product will run out. For every product included in the forecast it combines stock available at the Point B warehouse and on order with average monthly demand and projects stock month by month. Point B is the warehouse, so its count is the source of truth; hover a PB Avail number to see Fishbowl's count and where the two disagree. Visible to owner, admin, full-access users and operations.

## What's on the page
- **Search** ("Search part, name, fragrance…") — also matches status words like "at risk".
- **Status** dropdown (multi-select): **At risk**, **Review**, **Healthy**, **No demand**, with counts. Nothing ticked = all.
- **Monthly / Quarterly** toggle (desktop) — 12 monthly columns or 4 quarter-end columns.
- **Export** (desktop) — downloads a CSV. On a phone this is **Email to me** instead.
- **Variance report** (desktop) — downloads an Excel file comparing Fishbowl with Point B for every part: Summary, Differences, Needs a look and All parts.
- **Refresh inventory** — in one click: pulls a fresh Fishbowl snapshot, updates the Sassy and NI storefronts' stock from Point B, and re-reads Point B here. A line under the toolbar says what happened (e.g. "Fishbowl re-pulled (540 parts) · stores updated from Point B (285 in stock) · Point B re-read live"). Nothing changes in Fishbowl or Point B.
- **Point B** chip — "Loading Point B…", then "Point B live" (or "Point B live · N on Fishbowl" when some parts had to use Fishbowl's count). Red "Point B unavailable · using Fishbowl" means the live read failed and the whole forecast is on Fishbowl.
- **Fishbowl** badge on the right, e.g. "Fishbowl Oct 20 · 1d ago" — the age of the Fishbowl snapshot. It turns amber when 14+ days old. Owners/admins also see an **Upload** link here (goes to Integrations).
- Table: status dot, Part, Name, Brand (when the top bar is on "All"), Fragrance, **PB Avail** (hover for Fishbowl's count and the variance), **On Order** (editable), **Avg / Mo** (editable), then the projection columns. Click a header to sort.

## Stock: Point B, Fishbowl and variance
- **PB Avail** — what Point B can actually sell right now: physical stock minus anything on hold (Suspense / QC Hold), minus stock committed to open orders, and minus stock already picked for orders but not yet shipped. **The forecast and status run on this number.** Hover it to see the variance against Fishbowl and the physical / held / committed / picked breakdown.
- **Fishbowl** (hover a **PB Avail** number) — on hand in the latest Fishbowl snapshot. Desktop only; a phone shows PB Available alone.
- **Variance** (hover a **PB Avail** number) — Point B **physical** minus Fishbowl on hand (both totals, the same rule as the Variance report download). Blue **+** = Point B holds more than Fishbowl thinks; red **−** = less; "—" = can't be compared (the card says why). Desktop only.
- An amber **FB** tag in the PB Avail column means that part is forecast on Fishbowl's number instead, because Point B doesn't stock it or counts it in a different unit (e.g. cases vs eaches). Hover for the reason.

## Status meanings
Months of supply = (PB available + on order) ÷ avg monthly demand.
- **Healthy**: more than 3 months. **Review**: 1.5–3 months. **At risk**: 1.5 months or less (row tinted red). **No demand**: avg demand is 0.
- Projection cells: red = less than one month of demand left, yellow = under three months, green = three months or more.

## How to…
### See what's about to run out
1. Open the **Status** dropdown and tick **At risk** (and **Review** if you want).
2. Sort by status or PB Avail by clicking the column header.

### Find where Fishbowl and Point B disagree
1. Hover a product's **PB Avail** number to see its variance.
2. For every part at once, click **Variance report** at the top right (desktop). It downloads an Excel file with a **Summary** sheet (totals and how old the Fishbowl snapshot is), **Differences** (biggest gap first), **Needs a look** (parts in only one system, counted in different units, or with stock on hold) and **All parts**. Fix the count in Fishbowl, then download again after the next Fishbowl snapshot.

### Get the very latest numbers
Click **Refresh inventory**. Point B is already read live every time the page opens; the button also pulls a fresh Fishbowl snapshot instead of waiting for the next scheduled one.

### Change a product's demand or on-order quantity
1. Click into the **On Order** or **Avg / Mo** box on that row and type the number.
2. It saves automatically about half a second after you stop typing; the projections update immediately.

### Export the forecast
1. Filter the list the way you want (search, status, brand in the top bar).
2. Click **Export** — the CSV contains only the rows you see, always with 12 monthly projection columns.
3. On a phone, tap **Email to me** — the same CSV is emailed to your own address as an attachment.

### Open a product
Click any row (outside the editable boxes) to go to its product page.

## Good to know
- **Point B** numbers are read live from the warehouse system every time the page loads, so they're never stale. Stock on hold (Suspense / QC Hold) can only be released by Point B, not from this page.
- **Fishbowl** numbers and **On Order** come from a Fishbowl snapshot refreshed about three times a day (roughly 4 AM, 12 PM and 8 PM Eastern), or whenever someone clicks **Refresh inventory**. An **On Order** number you type is saved to the current snapshot only, so the next refresh replaces it with Fishbowl's figure.
- Because committed and picked stock is taken out of PB Avail *and* average demand is still subtracted month by month, the forecast leans slightly cautious until those orders ship.
- The Sassy and NI storefronts use the same PB Avail number to decide what shows as in stock (it's saved for them every 15 minutes). If Point B hasn't been saved for 6 hours, the stores fall back to Fishbowl's count.
- The Dashboard's **Review understock / Review overstock** counts use the same Point B-first numbers, so they match what this page shows when you click through.
- The CSV export includes the forecast on-hand and its source, Point B available, Point B physical, Fishbowl on hand and variance.
- **Avg / Mo** defaults to last-90-days units ÷ 3. Typing a number saves it to the product as a manual override; setting it back to 0 returns it to the automatic figure.
- Only products included in the forecast appear here; archived ones don't.
- Links from the Dashboard can open this page pre-filtered to understock (At risk + Review) or to **Overstock · slow movers**, shown as a violet chip you can clear with its ×.
- On a phone the view is monthly only, sorted by part, shown as cards with **Show 25 more**.`,
  },

  /* ─────────────────────────── Purchasing ───────────────────────────── */
  {
    path: "/inventory#out-of-stock",
    title: "Out of stock on each site",
    section: "Catalog",
    summary:
      "Read me: where each selling site (Sassy, NI, Faire, MarketTime) gets its stock number, and what a buyer sees and can do when a product has none.",
    body: `## What this is
We sell in four places, and each one treats "no stock" differently. This page says where each site's number comes from, when it calls a product out of stock, and what the buyer can still do. To see the numbers themselves, ask Sage: "what stock are the sites showing?" or "give me a CSV of SKUs and on hand by site". Sage reads all four live and gives a **Download CSV** button.

## Where the numbers come from
- **Sassy and NI (our storefronts):** Point B's available count for the part, refreshed every 15 minutes. If Point B has no fresh count, the last Fishbowl inventory snapshot is used.
- **Faire:** we push stock to Faire three times a day (about 5am, 1pm and 9pm Eastern). The number is Point B available plus the units Faire is already holding for its own open orders, so what a Faire buyer can order matches what we can ship.
- **MarketTime:** a push like Faire's is built but switched off. Until it is turned on, MarketTime shows whatever was typed in by hand, and most items have no quantity at all.

## At a glance
| | Sassy | NI | Faire | MarketTime |
|---|---|---|---|---|
| Calls it out of stock when | 18 or fewer on hand (retail), under 18 (wholesale), or switched off by hand | Same as Sassy | Available reaches 0 on a tracked listing | Not confirmed |
| Still listed? | Yes, marked "sold out" | Yes, marked "Sold out" | Yes, shown as out of stock | Yes |
| Can it be ordered? | No. Checkout stops it | No. Checkout stops it | No, on tracked listings. Untracked listings always sell | Yes, as far as we know |
| Back-in-stock email | No | Yes | Faire's own | No |
| Shows the number to buyers | No | No | No | The quantity, to reps |

## Sassy and NI: the rule
Both stores use the same rule.
- **Retail** holds the last 18 units back: a product reads sold out at 18 or fewer on hand.
- **Wholesale** may sell down to 18: it reads sold out under 18.
- **The In stock switch** on the product in [Products](/products) overrides the count. Switch it off and the product is sold out on both stores whatever the count says.
- **No count at all** (a product Point B and Fishbowl don't count): the switch alone decides, so it stays in stock until someone switches it off.
- **Checkout checks the quantity against stock on both stores.** A retail order can take up to on hand minus 18 (25 on hand = 7), and a wholesale order can take everything on hand, with cases counted in units. Ask for more and checkout says "We only have 7 of … available right now. Lower the quantity to check out." A product with no count isn't limited.
- The product page and the bag don't cap the quantity picker, so the shopper finds out at checkout.
- There is no "low stock" or "only 3 left" message on either store.

## Sassy: what the shopper sees
- The product stays on the site with a grey **sold out** pill, and the quick-add button is gone.
- On the product page the quantity picker is replaced by a disabled **sold out** button.
- There is no "notify me" on Sassy.
- **Checkout stops a sold-out item**, retail and wholesale, the same as NI: "is sold out. Remove it from your bag to check out." This catches a product that sold out while it was sitting in someone's bag.
- Wholesale reorder skips sold-out items and says "Not available right now".

## NI: what the shopper sees
- The product stays on the site with a **Sold out** pill. Sold-out products are left out of site search and the home page shelf, and sorted after in-stock ones on collection pages.
- Cards and the product page offer **Notify me** / **Alert me when it's back**: the shopper leaves an email and gets one message when the product is back (checked hourly).
- **Checkout stops a sold-out item**, retail and wholesale: "is sold out. Remove it from your bag to check out."
- In a bundle, sold-out pieces are marked and left out; the button adds the pieces that are available.

## One thing to know on both stores
A wholesale buyer looking at a product page or a product card sees the retail answer. At exactly 18 on hand the page says sold out even though wholesale is allowed to order it.

## Faire
- A listing we send a number for is **tracked**. When its available count reaches 0, Faire shows it out of stock and stops taking orders for it. Every one of our listings is set that way.
- A listing we never send a number for is **untracked**. Faire holds no quantity for it and keeps selling it. That is deliberate for displays, prepacks, kits and gift sets (507-, 509-, 511-, 512-, 513-, 517- and similar), because we hold no count for them and a 0 would wrongly take best sellers off Faire.
- Where one SKU sits on two listings (a product and its refill), the count goes on the main product and the refill stays untracked.
- If the push fails or the stock data is more than 26 hours old, nothing is sent and Faire keeps its last numbers.

## MarketTime
- Most items have no quantity, so reps see them as available.
- A few items were set to 0 or given a next-available date by hand. Those stay as typed.
- When the push is switched on, items will show Point B's available count; displays, prepacks and kits will be left alone, as on Faire.
- We have not confirmed whether MarketTime stops an order at 0 or only shows the number. Ask Blake before relying on it.

## How to
- **Take a product off sale everywhere we control:** switch **In stock** off on the product in [Products](/products). That covers Sassy and NI within about a minute. Faire and MarketTime need the listing changed there.
- **See what a site is showing for one product:** ask Sage "what do the sites show for 100-00-01?".
- **Find products that are out on one site but not another:** ask Sage "which SKUs show different stock across the sites?" and download the CSV.`,
  },
  {
    path: "/inventory/purchasing",
    title: "Purchasing",
    section: "Catalog",
    summary:
      "Work out which ingredients to order, one product family at a time: what's running low, what Kapra can make with what's on hand, and an order list per vendor coloured by how soon it has to go out.",
    body: `## What it's for
Turns "what's running low" (the Inventory page) into "what ingredients do I order, from whom, and how soon". It reads each product's recipe (bill of materials) from Fishbowl and works one **family** at a time — products that share an ingredient (the same tube, bottle, pump, fill or label) or the same product line, so testers sit with their parents. Read-only: nothing is ordered in Fishbowl. Visible to owner, admin, full-access users and operations.

## What's on the page
The page reads top to bottom in three numbered steps.

**1. Pick a family**
- A line says how many families need ordering now and roughly what that costs.
- The **family picker** lists every family, most urgent first. Each shows an **Order now** tag when something must go out, how many products are at risk or to review, how many products it has, and roughly what its order costs.
- **Settings** (right): **Make enough to stock for N months** sets how much to make, and **Minimums, prices & lead times…** opens the drawer described below. The round-arrow button re-reads recipes, stock and open POs from Fishbowl.

**2. What to make**
- One row per product: status dot, **Months left** (same colours as the Inventory page) and **Make** (editable — blue once you've changed it).
- **Ordering for** works like the Inventory page's status filter: the ticked statuses are the products you're ordering for (At risk + Review by default).
- Click a product to open it: **On hand**, **On order**, **Sells / month** and **Can make with ingredients** (now, and after this order in green), then its **recipe** — each ingredient, how much per unit, what we have, what the whole family needs, what's short, and where it is (Kapra, the FMG location, "made by Kapra" for fill). "Used in N products" marks a shared ingredient.

**3. What to order**
- The total, then one **card per vendor**: **Order now** (red — the products would run out before it could arrive and be filled), **Order soon** (amber) or **Can wait** (green), the amount, how many items and when it arrives.
- **Download PO** on a card saves that vendor's Fishbowl import file. **Review** opens the items so you can change quantities and see which products one buy covers. The **⋯** menu has **Print PO** and **Copy as text** (ready to paste into an email).
- **All POs in one file** and **Spreadsheet** sit at the top right of this step.
- **Needs checking** (only when there is something): ingredients to **send to Kapra first** because they're sitting somewhere else, and ingredients to **check in Fishbowl first** because they show zero everywhere with nothing on order. The second group may just not be counted in Fishbowl, so it's left out of the total.

**Minimums, prices & lead times** (from **Settings**) opens a drawer with every ingredient in the family, grouped by vendor:
  - Per vendor: **Run minimum** (the whole order must reach this many units — e.g. Kapra's batch size), **Each item at least** (e.g. 500 of each fragrance) and **Lead time**.
  - Per ingredient: **Price**, **Min**, **Multiple** (order in packs of) and **Lead** time. A blank box uses the vendor's rule, then Fishbowl — the grey number shows what's in effect, and blue boxes are your changes. Saves when you leave a box, for everyone.
  - What they mean: **Min** = never order less than this (a vendor's minimum, e.g. 1,200 labels). **Multiple** = order in packs of this — the amount is rounded up to it (cases of 48 bottles → 100 short becomes 144). **Lead** = days from ordering until it arrives at Kapra; with 2 weeks for filling it decides red/amber/green. Vendor **Run minimum** = the whole order to that vendor must reach this many units (Kapra's batch); **Each item at least** = every item on that order at least this many (e.g. 500 of each fragrance).
- When a vendor's order is under its run minimum, its card says how far under, and **Top up** (inside **Review**) spreads the extra across that vendor's items in proportion to how much each needs.

## How to…
### Order for the most urgent family
1. The most urgent family is already picked; use the family picker to change it.
2. Check the **Make** numbers (change any you disagree with).
3. On each red vendor card, click **Review** to adjust quantities if needed, then **Download PO** (or **All POs in one file** at the top of step 3).
4. In Fishbowl: **File → Import → Purchase Order**, pick the file. Each vendor arrives as a draft PO (Bid Request) with its usual contact, remit-to, ship-to, terms, carrier and standing note copied from its last PO, and Fishbowl assigns the PO number. Check it — especially the ship-to — and issue it.
5. In a card's **⋯** menu, **Print PO** gives a printable copy in the same layout to email the vendor, and **Copy as text** puts a plain list on the clipboard.

### Start from the Inventory page
Click **Order ingredients** on the Inventory page — Purchasing opens with the same status filter.

## Good to know
- **Ask Sage** can do this with you: "What should I order this week?", "What's in the Sea Salt mini hand creme?", "What uses the white lotion bottle?", or tell it a rule ("Kapra's minimum is 3,000 a run, 500 per fragrance") and it saves it. It can't issue POs — use **Download PO**.
- Fill ("goop") is made and held by Kapra and ordered from them with each run, so zero fill in stock is normal.
- "How soon" = months left on the most urgent product using the ingredient, minus the vendor's lead time plus 2 weeks for filling. When Fishbowl has no lead time, 8 weeks is assumed (shown as "~8 wk?").
- Ingredient stock counts Kapra, the FMG location and Point B (live); Amazon stock isn't counted.
- Prices come from the most recent purchase order for each ingredient (hover a cost to see which PO date), else Fishbowl's vendor price, else average cost — unless you've typed a price. Order quantities follow the minimums and multiples you set; without one, they're the exact shortfall.`,
  },

  /* ───────────────────────────── Bundles list ────────────────────────────── */
  {
    path: "/storefronts/bundles",
    title: "Bundles",
    section: "Catalog",
    summary:
      "Groups of products that save shoppers a percentage when bought together on the website — listed by set and scent, with status and % off editable right in the table.",
    body: `## What it's for
A bundle is a fixed group of products (for example a wash and a lotion) that takes a percentage off when a shopper buys them together. Bundles are for the retail website only — wholesale never sees them. Nothing is added to Products or Fishbowl: the store spots the group in the shopper's bag, and the order arrives as its ordinary products.

Most bundles belong to a **set** (for example "Sink Set") with one bundle per scent. A bundle that comes only one way is a **single bundle**.

Visible to owner, admin, full-access users, sales, marketing and customer care. **Customer care is view-only here**: they see a **View only** badge, the **New set** and **Single bundle** buttons are hidden, and Status and % off can't be changed. Ask Blake or Brooke if something needs updating.

## What's on the page
- **Search box** ("Search bundles or products") — matches the bundle name, its set, its page address and the products in it.
- **Status dropdown** — **Every status**, **Draft**, **Coming soon**, **On sale**, or **Needs something** (bundles missing something or with unpublished changes).
- **Single bundle** and **New set** buttons (top right).
- **Table**, grouped by set. Click a set's name to fold it shut or open. Bundles not in a set are grouped under **Single bundles**. Next to each set name is a count such as "3 on sale, 1 draft", plus **Rename** and **Add a scent** (or **Delete empty set** when the set has no bundles left).
- **Columns**:
  - **Bundle** — photo, scent (or name) and the products in it. Click to open the bundle.
  - **Status** — a dropdown: **Draft** (not on the store), **Coming soon** (page is on the store but can't be bought) or **On sale**.
  - **% off** — the saving. "Its own" underneath means this scent's percentage differs from the rest of its set.
  - **Price** — what the bundle costs with the saving, with the separate price crossed out. A "+" means the price depends on which products the shopper picks.
  - **Stock for** — about how many more bundles the stock allows. Amber means 50 or fewer. Red "Sold out: …" names the product that has run out. "Without …" means it is selling without a sold-out piece. "Not counted" means stock isn't tracked for it.
  - **Needs** — what is still missing: photos, short description, description, a real product, moments finished. **Unpublished changes** means edits are saved but shoppers can't see them yet.
  - At the end of the row: an arrow icon that opens the bundle's page on the store (not shown for drafts) and a pencil that opens the editor.
- The brand switch in the top bar (**All / NI / Sassy**) filters the list. Only the Natural Inspirations store shows bundles today, so choosing Sassy shows an empty list.

## How to…
### Put a bundle on sale (or take it off)
1. Find the bundle's row and open its **Status** dropdown.
2. Choose **On sale**, **Coming soon** or **Draft**.
3. **It changes on the store straight away — there is no confirmation on this page.** Choosing **Draft** takes its page off the store.

A bundle can only go **On sale** when it has at least two pieces, a percentage off, and every piece is a real product. If not, a red message says what is missing and nothing changes.

### Change the percentage off
1. Click the number in the **% off** column and type the new one.
2. Press Enter or click somewhere else. It saves and shoppers see the new price straight away. Press Esc to cancel.

### Change several bundles at once
1. Tick the box on each row, the box on a set's heading for every scent in that set, or the box in the table heading for everything shown.
2. In the bar that appears ("3 chosen"), pick **Set status…**, or type a number and click **Apply** for **% off**.
3. It is all or nothing: if one of the chosen bundles can't go on sale, none of them change and the message names the one that stopped it.
4. **Clear** unticks everything.

When you set the percentage for every scent of a set, it becomes the set's shared percentage. Change only some scents and those are marked "Its own".

### Make a new set
1. Click **New set**.
2. Type the **Name** (for example "Shower Duo") and the **Percent off**.
3. Under **Products in the set**, choose a product type from **Choose a product…** and click **Add**. Repeat for each product, and set **Qty** if the set holds more than one of something.
4. Under **Scents**, tick the scents to make (or **Choose all**). Only scents that come in every product of the set can be ticked.
5. Click **Make drafts**. One draft bundle is made for each scent. Nothing is on the store until you change the status.

### Add a scent to a set
1. On the set's heading row click **Add a scent**.
2. Tick the scents and click **Add**. Each starts as a draft with the set's products and shared settings.

### Make a single bundle
1. Click **Single bundle**, type a name and click **Create draft**.
2. The editor opens so you can add its products, words and photos.

### Rename a set
Click **Rename** on the set's heading, type the name and click **Save**. This is the name shoppers see in the menu; each scent keeps its own name and page address.

### Delete a bundle or a set
A bundle is deleted from inside its editor (**Delete bundle** at the bottom of the **Details** tab). A set can only be deleted once it has no bundles: its heading then shows **Delete empty set**, which deletes it straight away.

## Good to know
- Changing **Status** or **% off** on this page goes live at once. Other edits made inside a bundle wait as **Unpublished changes** until someone clicks **Publish** in the editor — changing the status here does not publish them.
- New sets and single bundles are made for the Natural Inspirations store.
- Stock is shared with ordinary sales of the same products, after 18 of each are kept in reserve, so "Stock for" is a ceiling, not a promise.
- Which sets are folded shut is remembered on your computer.`,
  },

  /* ──────────────────────────── Bundle editor ────────────────────────────── */
  {
    path: "/storefronts/bundles/[id]",
    title: "Bundle editor",
    section: "Catalog",
    summary:
      "Edit one bundle beside a live preview of its store page: what's included, the saving, words, photos and moments — edits save by themselves and reach shoppers when you click Publish.",
    body: `## What it's for
Everything about one bundle (one scent of a set, or a single bundle). The left side has the settings; the right side shows the bundle's real page on the store, including changes you haven't published yet. Open it by clicking a bundle on the Bundles page.

Customer care can open this page to look, but it is **view-only** for them: a **View only** badge replaces the Publish button and every field is locked.

## Saving and publishing
- Edits **save by themselves** about a second after you stop typing. The top bar says **Saving…**, then **Saved, not published**.
- Saved edits are **not on the store yet**. Click **Publish** (top right) to put them live. The bar then says **Published**; **Up to date** means there is nothing waiting.
- While the bundle's status is **Draft**, the button reads **Save to draft** instead. It keeps your changes on the bundle, but a draft is never on the store.
- **Discard** (appears when changes are waiting) throws away everything not yet published, after asking.
- If the bundle belongs to a set and you changed a setting the set shares, a note says "Publishing also updates the settings shared with this set's other scents."

## What's on the page
- **Top bar**: a back arrow to all bundles; the set name with a **scent dropdown** to jump to another scent of the same set; the **Status** dropdown; the page's store address (click to open it; not shown for drafts); the save message; **Discard**; **Publish**.
- **Four tabs**: **Details**, **Words**, **Photos**, **Moments**.
- **Live preview** on the right, with **Desktop** / **Phone** buttons and a reload arrow. Click something in the preview (the name, the price, a photo, a moment) to jump to the field that edits it.

### Details tab
- A line about stock: about how many more the stock allows and which product limits it, or a red/amber box when a piece is sold out.
- **What's included** — **Products in this bundle**: type a product, scent or part number and tick as many as you like, then **Done**. Each piece in the list has up/down arrows to reorder, a photo square (click to choose the photo shown for that piece), the name shown on the bundle page (click to change it), a quantity box and an **×** to remove it. A bundle holds up to 24 pieces.
- **Add something that isn't one exact product** (click to open): **Any scent of a product** lets the shopper pick the scent; **A piece that isn't a product yet (coming soon only)** adds a named placeholder — the bundle cannot go on sale while it has one. When the bundle has an any-scent piece, a tick box **Every piece has to be the same scent** appears.
- **Saving** — the **% off** box (1 to 90), showing the price separately and together. **Keep selling when a piece sells out**: the page says what's sold out and the rest (at least two pieces) still saves the same percentage. An amber "Can't go on sale yet: …" line says what is missing.
- **Where it shows** — **Set** (or "None, a single bundle"), **Scent, as shoppers choose it**, **Page address**, **Feature it in the Gifts + Bundles menu**, **Launch note, while coming soon** (for example "Coming 12/2026"), and **Offer a "Remind me" email signup while coming soon**.
- **Delete bundle** at the bottom.

### Words tab
- **Name** and **Short description, beside the photos**.
- **The story**: a **Heading** and the **Words** under it.
- **Benefits**: each has a **Title** and a line of text, with arrows to reorder and **×** to remove. **Add a benefit** adds another (up to 12).

### Photos tab
- **Image Library** picks a photo already in the library; **Upload photos** adds new ones (you can also drop files onto the grid). **Add from the products in this bundle** offers the products' own photos — click one to add or remove it.
- Drag photos to reorder, or use the arrows that appear on a photo. The first one showing is marked **First** and leads the page. A bundle holds up to 12 photos and its page shows 8 at a time (later ones are marked "Past the first 8").
- Under each photo, choose when it shows: **Always shows**, **While coming soon**, **Once on sale** or **Between dates** (then fill in **From** and/or **Until**). A photo that isn't showing today is faded and marked **Not showing now**.
- The **×** on a photo removes it from this bundle only; it stays in the Image Library.
- With no photos chosen, the page shows the products' own photos.

### Moments tab
A moment is a photo that opens to show the pieces that belong to it, like "In the shower" or "At the sink". One moment on its own shows as a wide photo.
- **Add a moment** (up to 6). Give it a title, click its photo square to choose a photo, and add pieces with **Add a piece…** or by dragging a piece onto it.
- **Position the photo** opens the framing box: drag the photo, use **Zoom**, and switch **Desktop** / **Phone** to frame each separately (**Same as desktop** removes the phone framing). **Change photo** swaps it.
- **Height** (**Short / Standard / Tall**) and **Opens on** (which moment is open when the page loads) apply to the whole group.
- A moment without a title, a photo or at least one piece stays off the page; an amber line says what it needs.

## How to…
### Change what's in a bundle
1. On **Details**, click in **Products in this bundle**, type to find the product and tick it. Untick to remove.
2. Set the quantity in the small box on its row if the bundle holds more than one.
3. Click **Publish** when you're ready for shoppers to see it.

### Put the bundle on the store
1. Open the **Status** dropdown in the top bar and choose **Coming soon** or **On sale**.
2. Confirm the question. **This goes live straight away, and any unpublished changes go out with it.**
3. **On sale** is greyed out until the bundle has at least two pieces, a percentage off, and no placeholder pieces.

Choosing **Draft** asks "Take … off the store?" and removes its page from the store.

### Change one scent without changing the rest of its set
Settings a set shares (the % off, benefits, the tick boxes, the launch note, moments) show a small line underneath:
1. "Shared by N scents." — click **This scent only** to give this scent its own value, then change it.
2. "This scent only." — click **Use the set's** to go back to the shared value, or **Use this on all N scents** to push this scent's value to every scent.
3. Click **Publish**. Shared changes reach the other scents when you publish.

Each scent always keeps its own photos, even when moments are shared.

### Delete a bundle
1. On **Details**, scroll to the bottom and click **Delete bundle**.
2. Click **Delete** to confirm. This removes the bundle and its store page and **cannot be undone**.

## Good to know
- The saving comes off by itself whenever a shopper's bag holds these pieces. A discount code never comes off an item already in a bundle, only off the rest of the bag. Store credit and free shipping always stack.
- When a piece sells out, shoppers see the bundle as sold out and can ask to be emailed; it goes back on sale by itself when the stock returns.
- Changing the **Page address** of a bundle that's on the store breaks links to the old address once it's published.
- If you leave the page with a change still saving, the browser warns you.
- A red "Your last change isn't saved" message means the save failed — check your connection and make the change again.`,
  },
  /* ──────────────────────────── Sales Analysis ───────────────────────────── */
  {
    path: "/sales",
    title: "Sales Analysis",
    section: "Sales",
    summary:
      "Sales for the whole business from the top down: headline figures, the year's run, what changed, and revenue cut by product, customer, state, rep and more. Click anything to drill down to a single order line.",
    body: `## What it's for
A read-only view of sales that starts with the whole business and lets you click down to one line of one order. It opens on every completed order, wholesale and D2C together; the **All / Wholesale / D2C** switch narrows the whole page to one channel. Visible to owner, admin, full-access users and sales.

## What's on the page
- Toolbar: search ("Search product, SKU, fragrance, customer…"), a channel switch (**All**, **Wholesale**, **D2C**), a period switch (**Month**, **3 months**, **12 months**, **Year to date**) and the end **month** and **year**.
- Six headline figures, each with its change against the same months last year: **Revenue**, **Orders**, **Average order**, **Customers** (with how many are new and how many did not come back), **Units** and **Margin** (revenue less product cost).
- **Revenue by month**: twelve pairs of bars, this period beside the same month last year.
- **What changed against last year**: the biggest risers and fallers by product line, customer, state or rep agency.
- A card for each way of cutting the same revenue: product line, customer, state, account type, rep agency, rep, order source, fragrance, channel and brand. Each card lists the top seven with share and change, and **See all** opens the full list.
- **Month by month**: one row per product (top 15, the rest folded into "Other") or per fragrance, with a column per month. Click a row to expand it.

## How to…
### See what is behind a number
1. Click any headline figure, month bar or row. A drawer opens on the right with that slice: its six figures, its month-by-month run, and a list to break it down further.
2. Under **Break down by**, pick an angle (product, fragrance, customer, state, account type, rep agency, rep, order source, month) and click a row to go one level deeper. Each click adds a filter chip at the top; click the x on a chip to drop it, or **Back** to undo the last step.
3. Use **Largest**, **Growing** or **Shrinking** to rank the list by size or by change against last year. Shrinking includes anything that sold last year and has not sold since.
4. The **Orders** list at the bottom shows every order in the slice. Click one to see its lines: product, units, price each, amount and margin, plus ship-to, PO and contact.
5. Inside an order, click a line to see all sales of that product, or a chip (customer, state, rep…) to see all sales for it.

### Get the lines into a spreadsheet
1. Open the drawer on the slice you want and click **Download lines**. You get one row per order line, with every column the page can cut by.

### Look at a different period
1. Pick the end **month** and **year**, then **Month**, **3 months**, **12 months** or **Year to date**. Every figure compares with the same months a year earlier.

### Look at wholesale or D2C alone
1. Click **Wholesale** or **D2C** in the toolbar. Every figure, card and the drawer narrow to that channel. On D2C the rep, agency, order source and account type cards drop away, because they do not apply to storefront orders, and each shopper counts as a customer by the name on the order.

### See how a rep or agency is doing
1. Click the agency in **By rep agency** (or the rep in **By rep**).
2. In the drawer, break it down by **Customer** and choose **Shrinking** to see which of their accounts are buying less than last year.

### Filter by brand
Use the **All / NI / Sassy** switch in the top bar.

## Good to know
- Sales come from completed Fishbowl orders, synced automatically several times a day. Revenue is the order line totals; shipping and subtotal lines are left out, so an order's product sales can be less than its Fishbowl total.
- Margin uses the product cost Fishbowl recorded on each line. It leaves out freight, fees and discounts taken off the order as a whole.
- For a month still in progress, last year is counted only up to the same day, so the comparison is fair.
- Rep, agency, order source and account type are whatever was typed on the Fishbowl order, so a misspelling shows up as its own row.
- Your search, channel, month and year are kept in the address bar, so you can bookmark or share a view.
- The separate Wholesale and D2C pages are gone; old links to them open this page with the switch already set.`,
  },

  /* ──────────────────────────── Store Finder ─────────────────────────────── */
  {
    path: "/sales/stores",
    title: "Store Finder",
    section: "Sales",
    summary:
      "Type a SKU and a zip code, city or state to list the wholesale stores there that bought it, with address, phone, rep, units and last order date.",
    body: `## What it's for
Answering "which stores near here carry this product?". It lists wholesale stores by where their orders shipped and what was on them. Visible to owner, admin, full-access users, sales and customer care. It shows no prices or revenue.

## What's on the page
- Toolbar: a product box ("SKU, product or fragrance"), a place box ("Zip code, city or state"), a period (**Ordered in the last 180 days** to start with; also 90 days, 12 months or 2 years), a sort order, and **Download**. With a full zip code typed, a distance choice appears (**Within 50 miles** to start with; 10 to 250).
- One row per store: name (and the billed account, when a chain's shop has its own name), address, **Miles** from the zip you typed (a dash until you type a five-digit zip), phone, rep and agency, last order date, and **Has it now?**: **Likely** when it ordered in the last 90 days, **Possible** when its last order was 91 to 180 days ago, **Unlikely** when older.

## How to…
### Find stores near a shopper that carry a product
1. Type the SKU, or part of the product name or fragrance, in the first box.
2. Type the shopper's five-digit zip code in the second box. You get the stores within 50 miles, nearest first, with the miles to each.
3. To widen or narrow the area, change **Within 50 miles**, or type the city or the state instead.

### List every store in a city or state
1. Leave the product box empty and type the city ("Austin" or "Austin, TX") or the state ("Texas" or "TX").

### List every store that carries a product
1. Type the SKU and leave the place box empty.

### Get the list into a spreadsheet
1. Click **Download**. You get every store in the list, not only the page on screen.

### Keep a store off the storefronts' Where to buy page
Shoppers on sassyandco.com and naturalinspirations.com can type a zip code on the **Where to buy** page (or ask the chat) and get up to five nearby stores. To leave an account out of that:
1. Find the store here and click **Hide from shoppers** under its name. Every location of that account is hidden.
2. To list it again, click **Show again** next to "Hidden from shoppers".
Owners, admins, full-access users and sales can do this; customer care sees the mark but can't change it.

## Good to know
- Wholesale accounts only. Online D2C orders from the storefronts and Amazon orders are never included.
- The list opens on stores that ordered in the last 180 days. **Likely** and **Possible** are a guide from how recently the store ordered, not a stock count: a store that has not reordered in a while may have sold through. Likely stores come first. Pick 12 months or 2 years to go further back; two years is the limit.
- The place is where the order shipped, so a chain shows one row per shop it ships to.
- Miles are straight-line, measured from the middle of the typed zip to the middle of the store's zip, so they are good to a mile or two and are not driving distance. Stores in the same zip show "Under 1".
- Typing only the start of a zip (three digits, say) lists that postal area without miles.
- The brand switch in the top bar narrows the products to NI or Sassy.
- What shoppers see is much less than this page: a zip code is required, they get at most five stores within 50 miles that ordered in the last 180 days, with name, address, phone and rough miles only. Distributors are never shown, nor is anyone who bought fewer than 12 units in two years (a person or a sample order, not a shop). Each visitor gets 10 searches an hour, and the two storefronts together get 500 a day; if that is ever passed, the lookup closes until the next day and a High task lands on the owner's list.
- Your search is kept in the address bar, so a result can be bookmarked or shared.`,
  },

  /* ──────────────────────────── Rep Directory ────────────────────────────── */
  {
    path: "/sales-team",
    title: "Rep Directory",
    section: "Team",
    summary:
      "The roster of independent sales reps and agencies — search, add reps, email selected reps from your Outlook, and invite reps to the rep portal.",
    body: `## What it's for
The directory of the outside sales reps who sell FMG brands, grouped by agency. Use it to look up a rep's contact details, email a group of reps, add new reps, and give reps a login to the rep portal. Visible to owner, admin, full-access users and sales.

## What's on the page
- Summary tiles (desktop): **Reps**, **Agencies**, **States**, **No email**.
- Search ("Search name, agency, territory, location"), an **All agencies** dropdown (includes "No agency" when some reps have none), and **Clear** when filtered.
- **Add rep**, **Mailing list** and **Email N reps** buttons.
- Table: checkbox, **Rep**, **Agency** (with agency code), **Territory**, **Mailing address** (street, city, state and zip), **Email**, **Phone**, **Portal**. Click a column header to sort. 25 reps per page with **Prev** / **Next**.
- Clicking a row opens that rep's page.

## How to…
### Update many reps at once from a spreadsheet, photo or PDF
1. Open **Ask Sage** (bottom right), click the paperclip and attach the file: an Excel or CSV spreadsheet, a photo, or a PDF.
2. Say what it is, e.g. "update the reps from this roster". Sage reads the columns and matches each line to a rep by name or email.
3. Sage shows a card with the counts: how many will change, how many are new, how many already match, and any lines it wasn't sure about. Answer its questions about the unsure lines.
4. Click **Review file** to download a spreadsheet showing what's on file beside the new value for every line. To fix something, change it in the "(new)" column (or put No under **Apply?** to leave a line out) and attach the file back to Sage.
5. Click **Apply N changes**. Nothing changes before that click.
6. Changed your mind? Click **Undo this import** on the card, or ask Sage to "undo my last import". Undo leaves alone anything someone edited after the import. Before anything changes, Sage saves a full copy of every record the import will touch; click **Backup from before** on the card to download it. If Undo isn't enough, **Restore from backup** puts every record from that import back exactly as it was, including anything edited since.

Good to know: a blank cell never erases what's on file. It can change name, agency, agency code, email, phone, address, territory and samples tier, and add reps who are not in the directory yet. Lists read from a photo or PDF are less sure than a spreadsheet, so check the review file first.

### Get mailing addresses for a mailing
1. Tick the reps you are mailing to, or tick nobody to get every rep shown (use the search and agency filter to narrow it).
2. Click **Mailing list**. An Excel file downloads with name, agency, street address, city, state, zip, territory, email and phone, ready for a mail merge or labels.
3. A note under the table says how many reps are missing a full address. To fix one, open the rep and type the street, city, state and zip straight into the **Mailing address** card. It saves by itself. Or ask Sage: "change Tana Erickson's address to …".

### Email a group of reps
1. Tick the checkbox next to each rep, or the header checkbox to select every rep in the current filter (all pages). Reps with no email can't be selected.
2. Click **Email N reps**.
3. Optionally add **Cc** addresses (comma-separated; cc'd on every copy).
4. Write the **Subject** and **Message** (plain text). You can use merge fields: {{firstName}}, {{repName}}, {{agency}}, {{territory}}, {{city}}, {{state}}, and sender fields {{senderName}}, {{senderFirstName}}, {{senderEmail}}.
5. Check the **Preview** for the first recipient, then click **Send N emails**.
6. The result shows "Sent X of Y" and lists any failures.

### Add a rep
1. Click **Add rep**.
2. Fill in **Name** (required) and any of Agency, Agency code, Email, Phone, Street address, City, State, Zip, Territory / Role, Samples tier.
3. Click **Add rep**.

### Invite a rep to the rep portal
1. Find the rep (they need an email on file) and click **Invite** in the Portal column.
2. A banner confirms "Invite email sent." or "Account already existed — portal access refreshed."

### Find who covers a region
Type a state, city or territory in the search, or sort by **Location** or **Territory**.

## Good to know
- Emails send from **your own connected Outlook** account, one separate email per rep (they don't see each other). If Outlook isn't connected, the pop-up links you to Settings to connect it and Send stays disabled.
- Portal invites need an **agency code** on the rep; the portal only shows that agency's customers. The rep gets an email to set a password.
- Editing and deleting a rep happen on the rep's own page.
- If a yellow banner says you're seeing the built-in roster (read-only), adding, editing and invites are unavailable until an admin finishes setup.`,
  },
  {
    path: "/sales-team/[id]",
    title: "Rep details",
    section: "Team",
    summary:
      "One rep's contact details, mailing address, agency assignment and agency teammates. Click any detail to change it; it saves by itself.",
    body: `## What it's for
The profile page for a single sales rep, opened by clicking a rep in the Rep Directory.

## What's on the page
- **Rep Directory** back link.
- Header with name, agency (and code), territory and location, plus action buttons:
  - **Email** (only if the rep has an email)
  - **Invite to portal** (only if the rep has an email and is in the editable roster) — changes to **Invited** when done
  - **Delete rep**
- A line under the header that shows **Saving…**, **Saved**, or what went wrong.
- **Contact** card: Name, Email, Phone.
- **Mailing address** card: Street, City, State, Zip. A note shows when the address is not complete.
- **Assignment** card: Agency, Agency code, Territory, Samples tier.
- **Agency team** card: other reps at the same agency — click one to jump to their page.
- "Coming soon" placeholders for Sales performance, Accounts and Activity (not built yet).

## How to…
### Update a rep's details
1. Click the detail you want to change (name, email, phone, any part of the address, agency, territory, samples tier) and type.
2. Click away or press Enter. It saves by itself and the line under the header says **Saved**. There is no Edit or Save button.
3. Press Escape while typing to put back what was there. A rep must keep a name.

### Change a rep's address by asking Sage
1. Ask Sage, e.g. "What is Jill Rowley's mailing address?" or "Change Jill Rowley's address to 912 E 4th Ave, Mitchell, SD 57301".
2. For a change, Sage says back what it will change and waits for your yes.

### Delete a rep
1. Click **Delete rep** at the top right.
2. Confirm the browser prompt. This removes the rep from the roster and **cannot be undone**.

### Email this rep
1. Click **Email**, write the subject and message (merge fields like {{firstName}} work), and click **Send 1 email**. It sends from your connected Outlook.

### Give the rep portal access
1. Click **Invite to portal**. The rep receives an email to set a password and then sees only their agency's data. The rep must have an agency code.

## Good to know
- If a yellow banner says the rep comes from the built-in roster, editing and invites are unavailable until an admin finishes setting up the rep table.`,
  },
  {
    path: "/sales-team/rep-analysis/[rep]",
    title: "Rep analysis",
    section: "Team",
    summary:
      "A printable year-to-date vs last-year performance review for one rep group, with a revenue bridge, product and customer breakdowns and recommended actions.",
    body: `## What it's for
A one-page performance review for a rep group (agency), meant to be printed or saved as PDF and sent to the agency principal. You usually reach it from the Dashboard's "Needs you" list, where a declining rep group shows a **Build analysis** button.

## What's on the page
- **Print / Save PDF** button (uses your browser's print dialog; the controls are hidden on the printout).
- Title: rep group name and the window, e.g. "2026 vs 2025 year-to-date (Jan 1 – October 20)" — always Jan 1 through yesterday for both years.
- **Summary**: last-year YTD, this-year YTD, **Variance** ($ and %), and **Buyers** (accounts that bought this year / total accounts, and last year's count).
- **YTD bridge** waterfall from last year's total to this year's, split into **Volume**, **Mix**, **Price** (continuing products) and **New** / **Lost** (products gained or dropped).
- **Products**: group by **Collection**, **Product** or **SKU**; filter **All / Growing / Declining / New this year / Dropped**; search; sortable columns (last year, this year, the five bridge parts, Δ); 12 rows per page.
- **Customers**: accounts with activity, filter **All / Growing / Declining / New this year / Lost**, search, sortable, 15 per page. Biggest declines show first.
- **Recommended actions**: a short numbered list generated from the numbers (e.g. which account to shore up, whether price is dragging).

## How to…
### Send a review to an agency
1. Open the analysis (Dashboard → **Build analysis** on the rep).
2. Optionally set the product grouping and filters you want on the printout.
3. Click **Print / Save PDF** and choose "Save as PDF" in the print dialog.
4. Attach the PDF to an email yourself — this page does not send anything.

### Find the accounts driving a decline
1. In **Customers**, choose **Declining** (or **Lost**).
2. Sort by **Δ** to see the biggest drops first.

## Good to know
- Revenue is Fishbowl order-line totals, excluding shipping and subtotal lines — the same rules as the Dashboard.
- Customers are matched to the rep group by agency, so the totals agree with the Dashboard alert.
- The page is read-only; there is no sidebar link to it.`,
  },

  /* ───────────────────────────── Sales Hub ───────────────────────────────── */
  {
    path: "/sales-hub",
    title: "Sales Hub",
    section: "Team",
    summary:
      "Sales enablement by retail channel: brand one-liner and pitch, channel talking points, and TTM customers, revenue and top products for each channel.",
    body: `## What it's for
A cheat sheet for selling into each wholesale channel (Gift, Salon/Spa, Pharmacy, Natural/Grocery, Hospital, Distributor, Hardware, Web, Flower, Casinos, Social Seller). It pairs ready-to-use messaging with the actual sales numbers for that channel. Visible to owner, admin, full-access users and sales.

## What's on the page
- **Brand banner**: the brand's **One-Liner** (with a copy button) and **Target Consumer**.
- **Select Channel** list on the left (a dropdown at the top on phones), each with its trailing-12-month revenue, sorted by revenue.
- For the selected channel:
  - Header with the channel's selling point (copyable) and a **% YoY** badge.
  - KPIs: **Customers**, **TTM Revenue**, **Total Orders**, **Avg / Customer**.
  - **Talking Points** — numbered pitch points for that channel.
  - **Brand Elevator Pitch** (click to expand) — the pitch (copyable) and brand pillars.
  - **Product & Fragrance Breakdown** (TTM): top 20 products with Revenue, Units and % of Channel. Click a product with several fragrances to expand the fragrance split.

## How to…
### Prepare for a call with a salon or spa
1. Click **SALON/SPA** in the channel list.
2. Read the **Talking Points** and copy the selling point or one-liner with the copy icon.
3. Check **Product & Fragrance Breakdown** to lead with what sells best in that channel.

### Switch brand messaging
Use the **NI / Sassy** switch in the top bar. The messaging follows the selected brand; when **All** is selected the NI messaging is shown, while the numbers combine both brands.

### Copy text for an email
Click the copy icon next to the one-liner, channel selling point or elevator pitch; it turns into a check mark when copied.

## Good to know
- Numbers are trailing 12 months from Fishbowl sales; YoY compares with the 12 months before.
- Messaging is fixed content maintained by the team, not editable on this page.
- Reps see a similar Sales Hub inside the rep portal.`,
  },

  /* ───────────────────────── Rep Portal Preview ──────────────────────────── */
  {
    path: "/sales-team/portal-preview",
    title: "Rep Portal Preview",
    section: "Team",
    summary:
      "Admin-only view of the live rep portal exactly as a chosen rep's agency sees it, in desktop or mobile size.",
    body: `## What it's for
Lets owners and admins see what an outside rep sees when they log in to the rep portal, without logging in as them. It shows the real, live portal — not a copy — scoped to the selected rep's agency. Only owner and admin roles can open it.

## What's on the page
- **Rep Directory** back link.
- **Viewing as** dropdown — lists reps that have an agency code, as "Name · Agency (code)". The first such rep is selected by default.
- **Desktop** / **Mobile** buttons — show the portal full width or at phone width.
- **Reload preview** button (circular arrow).
- **Open** — opens the same scoped portal in a new browser tab.
- The portal itself, which has the tabs reps use: Customers, Orders, Availability, Sales Hub, Assets, Contact.

## How to…
### Check what a rep can see
1. Choose the rep in **Viewing as**.
2. Click through the portal tabs in the preview — you'll only see that agency's customers and orders.
3. Click **Mobile** to check the phone layout, since most reps use phones.

### Refresh after a change
Click **Reload preview** after updating data (e.g. a customer's rep or an asset) to see the latest.

## Good to know
- Reps without an agency code can't be previewed ("A rep needs an agency code before their portal view can be scoped"). Type one into **Agency code** on the rep's page.
- Reps sign in at /portal and only ever see their own agency's customers.
- To give a rep access, use **Invite** in the Rep Directory.`,
  },
];
