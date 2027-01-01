/**
 * "What's new" — the changelog shown on the /whats-new page (top-bar ? menu).
 *
 * Hand-maintained, newest FIRST. When a user-facing feature ships, add an
 * entry at the top: plain language, what it does for the reader, one or two
 * sentences. A new top entry lights the dot on the ? icon for everyone until
 * they open What's new (tracked per browser in localStorage).
 *
 * `href` is optional; an entry whose page a role can't open is hidden from
 * that role (see HelpMenu), so link entries to the page they're about.
 */

export type WhatsNewEntry = {
  /** Unique and stable — the "seen" marker stores the newest id. */
  id: string;
  /** yyyy-mm-dd it shipped. */
  date: string;
  title: string;
  body: string;
  href?: string;
  linkLabel?: string;
};

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: "2027-01-01-live-order-flow",
    date: "2027-01-01",
    title: "Open orders that need attention from the flowchart",
    body: "Order Flow now refreshes every minute. Select a channel, a step or Needs attention to see individual orders and Amazon settlement periods, with a reason and a link to the record.",
    href: "/storefronts/order-flow",
    linkLabel: "Open live Order Flow",
  },
  {
    id: "2027-01-01-order-flow",
    date: "2027-01-01",
    title: "Follow orders from checkout to deposit",
    body: "Order Flow brings both websites, Faire, MarketTime and Amazon FBA together in one chart. Trace a channel or open Manual work for the checks Operations and Accounting handle.",
    href: "/storefronts/order-flow",
    linkLabel: "Open Order Flow",
  },
  {
    id: "2026-12-27-pointb-charge-check",
    date: "2026-12-27",
    title: "A fuller Point B charge check",
    body:
      "Point B Fields now checks the charges on the 50 newest shipped orders instead of five. If Point B doesn't respond, the page and the daily Point B email say so instead of looking all clear. The email also names orders whose charge and freight checks had to be skipped.",
    href: "/pointb-relationships",
    linkLabel: "Open Point B Fields",
  },
  {
    id: "2026-12-26-pointb-charge-orders",
    date: "2026-12-26",
    title: "See which orders a new Point B charge came from",
    body:
      "When Point B bills a charge type we haven't seen before, Point B Fields and the daily Point B email now name the orders it was on. Customer pickup, pick pack, Amazon and order change charges are now recognized.",
    href: "/pointb-relationships",
    linkLabel: "Open Point B Fields",
  },
  {
    id: "2026-12-16-delete-products",
    date: "2026-12-16",
    title: "Delete products, and archive them everywhere",
    body:
      "Archiving a product now also makes it unavailable on MarketTime and out of stock on Faire. Owners and admins can delete products for good, which deletes their MarketTime and Faire listings too. Right-click a product, or tick several.",
    href: "/products",
    linkLabel: "Open Products",
  },
  {
    id: "2026-12-16-where-its-live",
    date: "2026-12-16",
    title: "Copy, publish and archive many products at once",
    body:
      "On Products, tick rows or right-click one to copy it to a new SKU and UPC, publish it, download its details, or archive it. Each product's Marketplaces tab now starts with a checklist of where it's live: your store, MarketTime and Faire. Products that aren't on MarketTime or Faire yet can be listed from there. Sage's product sheet now has every field, shop text included.",
    href: "/products",
    linkLabel: "Open Products",
  },
  {
    id: "2026-12-16-add-products",
    date: "2026-12-16",
    title: "Add products with Sage, Excel or Duplicate",
    body:
      "Download the Excel template on Products, fill one row per product and attach it to Sage to add them all. Or give Sage a list of old and new part numbers and it copies the details across. On a product page, Duplicate makes a new product from that one and lets you change anything first. New products start unpublished, and UPCs are never copied.",
    href: "/products",
    linkLabel: "Open Products",
  },
  {
    id: "2026-12-13-task-steps",
    date: "2026-12-13",
    title: "Repeating tasks can have steps",
    body:
      "A repeating task can now be split into steps, each with its own person and due day (by business day 3, by the 15th, by the end of the month). Every step shows up as its own task and says what comes before and after it. Commissions is set up this way: A/R upload, the commission report, paying the reps, then QuickBooks.",
    href: "/task-list",
    linkLabel: "Open the Task List",
  },
  {
    id: "2026-12-13-filter-icons",
    date: "2026-12-13",
    title: "Icons on every filter",
    body:
      "Filters across FMG now carry an icon for what they filter (people, status, store, dates, money), and it moves when you point at it. The magnifier in a search box looks about while you type, and rows settle in when a list changes.",
  },
  {
    id: "2026-12-13-activity-log-groups",
    date: "2026-12-13",
    title: "Activity Log: one line for a batch",
    body:
      "Making a batch of discount codes or an automation used to fill the Activity Log with a line for every record. Changes one person makes seconds apart are now one line, such as \"Added 40 discount codes\". Click it to see each one.",
    href: "/activity",
    linkLabel: "Open the Activity Log",
  },
  {
    id: "2026-12-13-sage-usage-by-chat",
    date: "2026-12-13",
    title: "Sage Usage, chat by chat",
    body:
      "Sage Usage now shows one row for each chat instead of one for every question, with the chat's questions, total cost and whether any part fell short. Use the By chat / By question switch to go back to the old view.",
    href: "/sage-usage",
    linkLabel: "Open Sage Usage",
  },
  {
    id: "2026-12-13-repeating-tasks",
    date: "2026-12-13",
    title: "Tasks can repeat",
    body:
      "The Task List has a Repeating button for tasks that come round every week, month, quarter or year, such as on the first business day of the month. Each one is added to the list on its day. Two are set up: uploading the A/R report and paying commissions. You can also attach the A/R report to Sage and ask her to add it to A/R.",
    href: "/task-list",
    linkLabel: "Open the Task List",
  },
  {
    id: "2026-12-13-sage-rules",
    date: "2026-12-13",
    title: "See and adjust Sage's rules",
    body:
      "A new System page lists every action Sage can take and the rules she is given for each one, such as when she must ask before acting. Owners and admins can read them; the owner can reword one, and every save is kept as a numbered version (v1.1, v1.2…) that can be brought back.",
    href: "/sage-rules",
    linkLabel: "Open Sage Rules",
  },
  {
    id: "2026-12-12-sage-builds-automations",
    date: "2026-12-12",
    title: "Sage builds a whole automation",
    body:
      "Ask Sage to build an automation, such as a welcome series, a reorder reminder or a win-back. It asks five short questions, shows you one plan, then writes the emails and sets up the automation with who it's for, what starts and stops it, and each email on its day. It is always created switched off: you read the emails, send a test and turn it on yourself.",
    href: "/automations",
    linkLabel: "Open Automations",
  },
  {
    id: "2026-12-12-sage-product-photos",
    date: "2026-12-12",
    title: "Sage puts each product's photo in the email",
    body:
      "When Sage builds an email that features products, it now looks up each product's own front photo, fragrance, size and price in the catalog and puts the photo on that product's card. Prices follow who the email is for: retail prices for shoppers, wholesale prices for wholesale buyers, and none when it goes to both. No more empty photo slots to fill by hand. If a product has no front photo yet, Sage says which one. To fix an email you already have, ask Sage to add the product photos.",
    href: "/templates",
    linkLabel: "Open Email Templates",
  },
  {
    id: "2026-12-12-email-header-logo",
    date: "2026-12-12",
    title: "Built emails open with the brand logo",
    body:
      "Every email Sage or Generate with AI builds now has the Natural Inspirations or Sassy logo at the top, not the brand name as text. The logo version is picked to read on the header colour. In the email editor, the first Header block you add gets the logo too, and the block list and Properties panes are wider.",
    href: "/templates",
    linkLabel: "Open Email Templates",
  },
  {
    id: "2026-12-12-sage-email-offer-codes",
    date: "2026-12-12",
    title: "Sage picks or creates the discount code for an email",
    body:
      "When Sage builds an email and asks about an offer, choose Use a code we have to pick a live code for that brand, or Create a new code to make one on the spot. And when you ask Sage only for a discount code, it now offers to build an email about it.",
    href: "/templates",
    linkLabel: "Open Email Templates",
  },
  {
    id: "2026-12-12-email-preview-columns",
    date: "2026-12-12",
    title: "Email previews show columns side by side again",
    body:
      "Two- and three-column sections were showing stacked in the email editor and in previews, because the preview was narrower than a real inbox. The editor, the quick look, the Send Email preview and the Automations preview now show the desktop layout. Use the phone button to see how it stacks on a phone.",
    href: "/templates",
    linkLabel: "Open Email Templates",
  },
  {
    id: "2026-12-12-d2c-brand-scope",
    date: "2026-12-12",
    title: "Email only Sassy shoppers, or only NI shoppers",
    body:
      "The brand switch at the top of the page (All · NI · Sassy) now works on the D2C customer list too. Pick Sassy and the list shows only shoppers who have bought Sassy, so Select all and Send email reach only them. A note above the table tells you when a brand is on.",
    href: "/customers?channel=d2c",
    linkLabel: "Open D2C customers",
  },
  {
    id: "2026-12-12-sage-edits-emails",
    date: "2026-12-12",
    title: "Sage can change an email it already built",
    body:
      "After Sage builds a draft email, just tell it what to change: \"put the logo at the top\", \"add the fragrance under each name\", \"make it funnier\". It now changes the same draft and no longer builds a second copy. Ask it to \"keep both versions\" if you want the old one left alone.",
    href: "/templates",
    linkLabel: "Open Email Templates",
  },
  {
    id: "2026-12-11-merge-product-photos",
    date: "2026-12-11",
    title: "Merge duplicates now covers product photos",
    body:
      "In the Image Library, Select now lets you tick product photos as well. Pick the copies, press Merge duplicates and choose the one to keep: every product, fragrance, page, post, email and bundle that used the others now uses it. When a product photo is among the picks, the one to keep must be a product photo.",
    href: "/marketing/assets",
    linkLabel: "Open Image Library",
  },
  {
    id: "2026-12-11-merge-duplicate-photos",
    date: "2026-12-11",
    title: "Merge duplicate photos, and browse to a folder when uploading",
    body:
      "In the Image Library, click Select, pick two or more photos that are the same picture, then Merge duplicates. Choose the one to keep: every page, blog post, email and bundle that used the others now uses it, and the others leave the library (they are deleted after 30 days). When you upload a photo, the Folder step is now a browser: pick the brand, then Products or Marketing, then the folder.",
    href: "/marketing/assets",
    linkLabel: "Open Image Library",
  },
  {
    id: "2026-12-11-photo-details-on-upload",
    date: "2026-12-11",
    title: "Photo details asked on every upload",
    body:
      "Whenever you upload a photo (in the Image Library, on a product, or while building an email, post, page or bundle) you are now asked for its name, folder, who can use it, description and alt text before it is saved. Several photos at once are stepped through one by one, and the folder and sharing you pick carry to the rest. Leave the description or alt text empty and Sage still writes it. In the Image Library, the arrows at the top of a photo (or the left and right arrow keys) now move to the previous or next photo.",
    href: "/marketing/assets",
    linkLabel: "Open Image Library",
  },
  {
    id: "2026-12-11-where-to-buy",
    date: "2026-12-11",
    title: "Where to buy on Sassy and NI",
    body:
      "Shoppers can now find a store near them: a Where to buy page on each storefront, and the chat can look one up too. They enter a zip code and get up to five nearby stores that ordered recently, with address and phone. To keep the store list from being copied, searches are limited per visitor and per day. In the Store Finder, click Hide from shoppers under a store to leave that account out.",
    href: "/sales/stores",
    linkLabel: "Open Store Finder",
  },
  {
    id: "2026-12-11-store-finder-miles",
    date: "2026-12-11",
    title: "Store Finder: miles from a zip code",
    body:
      "Type a five-digit zip code in the Store Finder and the list now shows how many miles each store is from it, nearest first. Pick how far to look, from 10 to 250 miles (50 to start with). Miles are straight-line between zip codes, so treat them as a guide, not driving distance. The download has the miles too.",
    href: "/sales/stores",
    linkLabel: "Open Store Finder",
  },
  {
    id: "2026-12-10-store-finder",
    date: "2026-12-10",
    title: "Store Finder: which stores near a zip carry a product",
    body:
      "A new page under Sales. Type a SKU, product name or fragrance, and a zip code, city or state, and get the wholesale stores there that ordered it in the last 180 days: address, phone, rep, units and last order date. Each store is marked Likely to have it (ordered in the last 90 days) or Possible (91 to 180 days ago). Either box works alone, and Download gives you the list as a spreadsheet.",
    href: "/sales/stores",
    linkLabel: "Open Store Finder",
  },
  {
    id: "2026-12-10-sales-custom-dates",
    date: "2026-12-10",
    title: "Sales: pick your own dates and what to compare with",
    body:
      "Sales Analysis has a new Custom dates period: choose any start and end date, up to two years. Next to it, choose what the figures are compared with: the same dates last year, the period just before, or any other dates you pick. The link in the address bar keeps your choice, so it can be shared.",
    href: "/sales",
    linkLabel: "Open Sales Analysis",
  },
  {
    id: "2026-12-10-shift-select",
    date: "2026-12-10",
    title: "Hold Shift to select a run of rows",
    body:
      "On any list with tick boxes, tick one row, hold Shift and tick another: every row in between is selected too. Shift and untick clears a run the same way. It now works on Customers, Sales Team, Bundles, Faire Payouts and the Image Library, as it already did on Tasks, Blog and Social.",
    href: "/customers",
    linkLabel: "Open Customers",
  },
  {
    id: "2026-12-09-photo-reps-switch",
    date: "2026-12-09",
    title: "Choose which product photos reps can see",
    body:
      "Click a photo on a product page and set Who can use it to Our team only to keep it off the rep portal; it gets a Team only badge. Every photo starts as shared with reps. The store's product page and the Faire and MarketTime listings are not affected.",
    href: "/products",
    linkLabel: "Open Products",
  },
  {
    id: "2026-12-09-copy-fragrance-notes",
    date: "2026-12-09",
    title: "Copy fragrance notes from another product, and clearer email problems",
    body:
      "On a product page, Fragrance notes now has Copy from product: search by part number, check the notes, confirm. Sage can do it too if you ask. And when an email to reps can't send, the pop-up now says why (no subject, no message, or Outlook needs reconnecting) and what to do; Sage can check your Outlook connection for you.",
    href: "/products",
    linkLabel: "Open Products",
  },
  {
    id: "2026-12-09-rep-portal-invite",
    date: "2026-12-09",
    title: "Rep portal invitations look like Natural Inspirations, and you can see who is in",
    body:
      "The email a rep gets when you invite them to the portal is now a proper Natural Inspirations welcome. In the Rep Directory, the Portal column shows Member for reps who are already in, Invited for those who haven't opened it yet (click to send it again) and Staff for FMG logins.",
    href: "/sales-team",
    linkLabel: "Open Rep Directory",
  },
  {
    id: "2026-12-08-markettime-photo-order",
    date: "2026-12-08",
    title: "MarketTime's and Faire's photos follow the order you set on the product",
    body:
      "Drag a product's photos into a new order on its Media tab and the photos on MarketTime and Faire are put in the same order on their own, the first one as the main image. It takes up to a minute and can be undone. The Make main link is gone: the first photo leads.",
    href: "/products",
    linkLabel: "Open Products",
  },
  {
    id: "2026-12-08-sage-usage-cost",
    date: "2026-12-08",
    title: "Sage Usage: what each question and each chat cost",
    body:
      "Sage Usage now has a Cost column for every question, a total for the period at the top, and a total for the whole chat when you open one. Real costs are kept from today on; earlier questions show an estimate with a ~ in front.",
    href: "/sage-usage",
    linkLabel: "Open Sage Usage",
  },
  {
    id: "2026-12-08-discounts-table",
    date: "2026-12-08",
    title: "Discounts: a clearer table, with an On / Off switch on every code",
    body:
      "Each code now shows its store in its own column and its dates under its status. Pausing a code is a labelled On / Off switch, Codes and Edit are buttons that say what they do, and hovering a row gives you a button to copy the code.",
    href: "/storefronts/discounts",
    linkLabel: "Open Discounts",
  },
  {
    id: "2026-12-08-lists-settle-everywhere",
    date: "2026-12-08",
    title: "Every list now settles in when you filter, sort or change page",
    body:
      "On Products and every other page with a table, the rows come in one after another when a filter, a search, a sort or a page change gives you a different list, so it is plain the list has changed. Editing or adding a single row leaves the list still.",
  },
  {
    id: "2026-12-08-self-improvement",
    date: "2026-12-08",
    title: "Self Improvement: the portal reviews itself every morning",
    body:
      "A new page under System lists ideas for making the portal better, drawn from where Sage fell short, open bug reports and the pages people ask about most. Open an idea to approve it, dismiss it or add it to the Task List. Nothing changes until you approve it.",
    href: "/self-improvement",
    linkLabel: "Open Self Improvement",
  },
  {
    id: "2026-12-08-task-list-pills",
    date: "2026-12-08",
    title: "Task List: change status, priority and due date right in the list",
    body:
      "Status, priority and due date are now small coloured pills. Click one to change it without opening the task: status and priority open a short menu, the due date opens the calendar. Late tasks show in red and tasks due today in amber.",
    href: "/task-list",
    linkLabel: "Open Task List",
  },
  {
    id: "2026-12-08-customers-faster",
    date: "2026-12-08",
    title: "Customers filters faster, and switches lists without reloading",
    body:
      "Filtering and searching wholesale customers now shows the list in about a second where it took three or more, and search waits until you stop typing. Switching between Wholesale and D2C no longer reloads the page: each list stays as you left it, with its filters and page.",
    href: "/customers",
    linkLabel: "Open Customers",
  },
  {
    id: "2026-12-07-customers-one-page",
    date: "2026-12-07",
    title: "One Customers page, and a new look for emailing customers",
    body:
      "Wholesale and D2C customers are now one page with a switch at the start of the toolbar. Tick customers and the bar at the bottom offers Send email and Assign workflow; the email window is new, with what you write on the left and the email as your first customer will see it on the right.",
    href: "/customers",
    linkLabel: "Open Customers",
  },
  {
    id: "2026-12-07-sync-all-faster-images",
    date: "2026-12-07",
    title: "One Sync all button on Orders, and a faster Image Library",
    body:
      "Orders has one Sync all button in place of three: it checks MarketTime, Faire and prebooks together and tells you what each one found. The Image Library opens in about a second where it used to take ten, shows small copies of each picture so the grid fills in quickly, and comes back at once when you return to it.",
    href: "/storefronts/purchases",
    linkLabel: "Open Orders",
  },
  {
    id: "2026-12-07-sales-drill-down",
    date: "2026-12-07",
    title: "Sales Analysis now drills down to a single order line",
    body:
      "Sales Analysis fills the whole screen and opens with the full picture: revenue, orders, average order, customers, units and margin against last year, what grew and what shrank, and the same sales cut by product, customer, state, account type, rep and order source. Click any figure, bar or row to open a drawer and keep narrowing, all the way to one order and its lines. Download lines saves whatever you are looking at as a spreadsheet. Wholesale and D2C are now a switch on the one page.",
    href: "/sales",
    linkLabel: "Open Sales Analysis",
  },
  {
    id: "2026-12-06-faire-gtin",
    date: "2026-12-06",
    title: "Barcodes now go to Faire too",
    body:
      "Marketplaces now compares each product's UPC with the GTIN on its Faire listing and lets you push FMG's barcode there, the same way as to MarketTime. A barcode Faire would refuse is stopped first, with the reason.",
    href: "/products/marketplaces",
    linkLabel: "Open Marketplaces",
  },
  {
    id: "2026-12-06-offboarding",
    date: "2026-12-06",
    title: "Removing someone now comes with a 24-hour checklist",
    body:
      "Removing someone on Settings, then Team, takes their FMG access away at once without deleting anything they made, then gives you a checklist of the other systems to close within 24 hours. Team shows how much time is left until it is finished. Removed people lists everyone taken off, with Give access back if they return.",
    href: "/settings?section=team",
  },
  {
    id: "2026-12-06-access-review",
    date: "2026-12-06",
    title: "Access review for owners",
    body:
      "Every 90 days an owner checks who can still sign in. Settings, then Team, shows when the next review is due; Review access lists everyone with when they last signed in, and you choose Keep or Remove for each and sign it off.",
    href: "/settings?section=team",
  },
  {
    id: "2026-12-06-faire-customer-payments",
    date: "2026-12-06",
    title: "Faire Payouts lists each customer payment",
    body:
      "Faire Payouts now shows one row per customer payment (each paid order) instead of one row per day. Tick and search individual customers, then click Create deposit: it lists the payment to receive from each customer against their Fishbowl invoice, and the deposit lines (commission, fees, freight difference) that bring it to what Faire sent. Days already marked entered stay marked.",
    href: "/accounting/faire-payouts",
    linkLabel: "Open Faire Payouts",
  },
  {
    id: "2026-12-06-sign-in-lock",
    date: "2026-12-06",
    title: "Sign-in locks after 10 wrong passwords",
    body:
      "Ten wrong passwords in a row now lock that account's sign-in for 30 minutes. To get back in sooner, click Forgot? on the sign-in page and set a new password.",
  },
  {
    id: "2026-12-06-two-step-sign-in",
    date: "2026-12-06",
    title: "Two-step sign-in and stronger passwords",
    body:
      "You can now protect your account with a code from your phone as well as your password: Settings, then Password & sign-in, then Set up two-step sign-in. New passwords need at least 12 characters with upper case, lower case, a number and a special character, and they run out after a year.",
    href: "/settings",
  },
  {
    id: "2026-12-06-markettime-extra-photos",
    date: "2026-12-06",
    title: "Set all of MarketTime's photos from a product",
    body:
      "On a product's Media tab, the MarketTime box now sets the main image and up to six extra images in one go. Tick the photos to use, click Make main on the one that should lead, then Update MarketTime's photos. Anything replaced or removed is saved first, so it can be undone. The Marketplaces grid also counts MarketTime's extra images now.",
  },
  {
    id: "2026-12-06-marketplaces-one-grid",
    date: "2026-12-06",
    title: "One grid and one push for MarketTime and Faire",
    body:
      "A product's Marketplaces tab is now a single grid: FMG, MarketTime and Faire side by side, with every difference marked. There is no preview step any more. The changes are ticked for you, and one button pushes them to both sites at once.",
  },
  {
    id: "2026-12-05-customer-service-glass",
    date: "2026-12-05",
    title: "Customer Service has a new look",
    body:
      "The inbox now matches the rest of the portal: three glass panels for the queue, the conversation and the customer. A customer who has waited 15 minutes shows in red. Reading back up a conversation no longer gets pulled to the bottom when a new message arrives; a New message button appears instead. Messages sent close together read as one turn, and the reply box holds Reply / Note and Send in one place.",
    href: "/customer-service",
  },
  {
    id: "2026-12-05-products-sync-columns",
    date: "2026-12-05",
    title: "See which sites match, on the Products list",
    body:
      "The Products list now shows when each product was last updated, and whether its Faire and MarketTime listings match FMG. Hover a \"differ\" badge to see which fields are off, sort by either column, or use the new sync filter to list only the products that need a push. Sassy and Natural Inspirations read FMG directly, so they always match. Amazon is coming.",
  },
  {
    id: "2026-12-05-product-photos-from-library",
    date: "2026-12-05",
    title: "Add product photos from the Image Library",
    body:
      "Add photos on a product now gives two choices: upload new photos from your computer, or browse the Image Library and pick one that is already there. The picked photo is added to the product with the type you chose in Tag as.",
  },
  {
    id: "2026-12-05-faire-keep-saves-photo",
    date: "2026-12-05",
    title: "Keeping a Faire photo saves it to the product",
    body:
      "On a product's Media tab, a photo that is only on Faire and ticked Keep is now also saved to the product's own photos when you update Faire, so the store shows it too. It is Faire's copy of the picture; upload the original instead if you have it.",
  },
  {
    id: "2026-12-05-key-date-pages",
    date: "2026-12-05",
    title: "Key Dates: a page for each date, and filters",
    body:
      "Key Dates now looks like the Task List, with a search box and Group, Owner and Status filters. Click a key date to open it on its own page, with this year's start, due and day and everything about its rule. Changes save on their own, like a task.",
    href: "/key-dates",
    linkLabel: "Open Key Dates",
  },
  {
    id: "2026-12-04-replace-photo",
    date: "2026-12-04",
    title: "Replace a photo without retyping its details",
    body:
      "Open a photo on a product page or in the Image Library and click Replace photo. The new picture takes its place and keeps the title, description, alt text, tags and order. In the Image Library it is swapped everywhere the old one was used.",
    href: "/marketing/assets",
    linkLabel: "Open the Image Library",
  },
  {
    id: "2026-12-04-whats-new-page",
    date: "2026-12-04",
    title: "What's new has its own page",
    body:
      "The list of updates is now a full page instead of a small pop-up. It is grouped by month and day, you can search it or narrow it to one part of the portal, and anything added since you last looked is marked New.",
    href: "/whats-new",
    linkLabel: "Open What's new",
  },
  {
    id: "2026-12-04-new-task-email",
    date: "2026-12-04",
    title: "An email when someone adds a task for you",
    body:
      "Every three hours, if someone added tasks to your list, you get one email listing the new ones and who added them. If nothing new was added, no email is sent. Tasks you add for yourself don't trigger one.",
    href: "/task-list",
    linkLabel: "Open the Task List",
  },
  {
    id: "2026-12-04-sage-usage-resolved",
    date: "2026-12-04",
    title: "Mark a Sage miss as resolved",
    body:
      "On the dashboard's Where Sage fell short card, click the check beside a question once you've dealt with it and it leaves the list. Sage Usage has the same Mark resolved button on each row, and a Resolved filter to see them again or put one back.",
    href: "/sage-usage",
    linkLabel: "Open Sage Usage",
  },
  {
    id: "2026-12-04-sage-mass-import",
    date: "2026-12-04",
    title: "Give Sage a spreadsheet or a photo and she updates records in bulk",
    body:
      "Attach an Excel file, a photo or a PDF to Sage and say what it is. It works for reps, products, storefront accounts (rep and account number) and key dates. She matches each line to a record, shows what would change, and gives you a review file. Nothing changes until you click Apply, and you can undo it afterwards. A full copy of every record is saved before it changes, and you can download it or restore from it on the card. Prices, stock and costs are not included.",
  },
  {
    id: "2026-12-04-rep-mailing-addresses",
    date: "2026-12-04",
    title: "Rep mailing addresses: see them, download them, change them without an Edit button",
    body:
      "The Rep Directory now shows each rep's full mailing address. Click Mailing list to download the addresses as an Excel file for labels or a mail merge. Tick reps first to get only those. On a rep's page, click any detail to change it and it saves by itself. Sage can also tell you a rep's address or change it for you.",
    href: "/sales-team",
    linkLabel: "Open Rep Directory",
  },
  {
    id: "2026-12-04-sage-usage",
    date: "2026-12-04",
    title: "Sage Usage page, and a cleaner dashboard",
    body:
      "Owners and admins can see every question the team asked Sage, and where Sage fell short, on the new Sage Usage page under System. Dashboard cards have a softer, more modern look.",
    href: "/sage-usage",
    linkLabel: "Open Sage Usage",
  },
  {
    id: "2026-12-04-ask-sage",
    date: "2026-12-04",
    title: "Ask Sage first: it can now fix product descriptions, pause codes and send problems to Blake",
    body:
      "Your dashboard has an Ask Sage box with one-click questions. Sage can now rewrite a product's description, pause or re-date a discount code, and explain Bundles and Faire Payouts. If something isn't working, tell Sage and it will check, then offer to send it to Blake. Use the thumbs under an answer to say if it helped.",
    href: "/dashboard",
    linkLabel: "Open the dashboard",
  },
  {
    id: "2026-12-03-new-look",
    date: "2026-12-03",
    title: "A lighter look, bigger text and an easier menu",
    body:
      "The menu on the left is now light, with larger words and one clear highlight on the page you're on. Click a section such as Storefronts to open its pages. Small text across the site is larger and darker, so it's easier to read.",
  },
  {
    id: "2026-12-03-wholesale-onboarding",
    date: "2026-12-03",
    title: "Wholesale sign-up finds returning shops; Approve creates new ones in Fishbowl",
    body:
      "Shops signing up on Sassy or NI are matched to their Fishbowl customer ($150 minimum) or marked new ($300). Approving a new shop on Accounts creates it in Fishbowl with its territory and sends the orders it placed while waiting. Wholesale is NET 30, invoiced by Stripe when it ships.",
    href: "/storefronts/accounts",
    linkLabel: "Open Accounts",
  },
  {
    id: "2026-12-03-catalog-view-only",
    date: "2026-12-03",
    title: "Customer care can look up products, stock, bundles and codes",
    body:
      "For customer care, Products, Bundles, Inventory and Discounts are now view-only, marked View only. In the Image Library you can still add images, and change or delete the ones you added.",
    href: "/products",
    linkLabel: "Open Products",
  },
  {
    id: "2026-12-03-dashboard-own-view",
    date: "2026-12-03",
    title: "Your dashboard is just yours",
    body:
      "The dashboard now shows only your own view, with no tabs for the others. Numbers and plans on Julie's Today opens the full dashboard right underneath.",
    href: "/dashboard",
    linkLabel: "Open the dashboard",
  },
  {
    id: "2026-12-03-reports-publish-pins",
    date: "2026-12-03",
    title: "Publish reports to the people you pick, and pin tiles to your dashboard",
    body:
      "Publishing a report now asks who can see it: everyone, only some roles, or just you. Changes to a published report stay with you until you click Publish changes, so nobody sees a half-finished version. Use a tile's menu to pin it to your own dashboard, where it stays live.",
    href: "/reports",
    linkLabel: "Open Reports",
  },
  {
    id: "2026-12-02-reports-sage-tray",
    date: "2026-12-02",
    title: "Ask Sage for report tiles and pick from live options",
    body:
      "On a report, type a question and Sage offers a few tiles that answer it, each already showing your real numbers. Add the one you like, or open it in the editor to adjust it first. Starting a new report works the same way: describe what you want and pick from the options.",
    href: "/reports",
    linkLabel: "Open Reports",
  },
  {
    id: "2026-12-02-prebooks-as-orders",
    date: "2026-12-02",
    title: "Holiday prebooks are orders now, and go to Fishbowl",
    body:
      "Each new holiday prebook now shows up on Orders as a wholesale order with its own invoice, like Faire and MarketTime, and is sent to Fishbowl as an estimate under the buyer's Fishbowl customer. Pick Holiday prebook in the Source filter to see just those. Marketing can now open Orders too.",
    href: "/storefronts/purchases?source=prebook",
    linkLabel: "Open prebooks",
  },
  {
    id: "2026-12-02-today-sales-ytd",
    date: "2026-12-02",
    title: "Sales on Today: the year so far, by channel",
    body:
      "The Sales line on Today now shows sales for the year so far against last year to the same day, with Wholesale and D2C side by side and each one's change. When a channel falls behind, the button takes you straight to that channel's sales. Pages also now show a grey outline of what's coming while they load, instead of a spinner.",
    href: "/dashboard",
    linkLabel: "Open the dashboard",
  },
  {
    id: "2026-12-02-storefront-pages-one-layout",
    date: "2026-12-02",
    title: "Prebookings moved into Orders; storefront pages tidied",
    body:
      "Holiday prebookings moved onto the Orders page. Orders, Discounts and Accounts now look like Products: one toolbar, the table, totals underneath.",
    href: "/storefronts/purchases",
    linkLabel: "Open Orders",
  },
  {
    id: "2026-12-02-report-tile-editor",
    date: "2026-12-02",
    title: "Edit report tiles yourself",
    body:
      "On any report you own, click the pencil on a tile (or Add tile) to change it by hand: show it as a number, chart, pivot or table, pick the data, measure, grouping and filters, and watch a live preview as you go. No need to ask Sage for every tweak.",
    href: "/reports",
    linkLabel: "Open Reports",
  },
  {
    id: "2026-12-02-reviews-and-feedback",
    date: "2026-12-02",
    title: "Reviews and feedback, one page",
    body:
      "Product reviews and store feedback (testimonials included) now share one page, laid out like Products: a toolbar, a table, click a row for the full story. Approve reviews or mark feedback read right from the row, and grab the insert QR and email review links from Review links.",
    href: "/storefronts/reviews",
    linkLabel: "Open Reviews & Feedback",
  },
  {
    id: "2026-12-02-dashboard-per-person",
    date: "2026-12-02",
    title: "A dashboard for each of us",
    body:
      "The dashboard now has a tab per person, and you land on yours. Julie: Today plus who's carrying what across the team. Brooke: her tasks, posts to approve, failed posts, the content calendar, the marketing plan and the image library. Blake: the full dashboard. Karen: support tickets, orders to enter in Fishbowl, wholesale shops and reviews to decide, and her tasks.",
    href: "/dashboard",
    linkLabel: "Open the dashboard",
  },
  {
    id: "2026-12-02-orders-archive-cancel",
    date: "2026-12-02",
    title: "Archive or cancel orders",
    body:
      "On Storefront orders, tick any Faire, MarketTime, NI or Sassy orders to archive them, restore them, or cancel them. Cancelling stops FMG entering them in Fishbowl, emailing about shipping or charging a card, and lists what still needs doing elsewhere, such as voiding it in Fishbowl or refunding a customer.",
    href: "/storefronts/purchases",
    linkLabel: "Open Orders",
  },
  {
    id: "2026-12-02-today-view",
    date: "2026-12-02",
    title: "A calmer dashboard: Today",
    body:
      "The dashboard now opens on Today: six lines, always in the same order (sales, marketing, approvals, accounting, inventory and customer service), each either all set or saying what is waiting. Review opens the work right there, and when everything is cleared it says you are all caught up. The full dashboard is one click away under Everything, and the page remembers which one you prefer.",
    href: "/dashboard",
    linkLabel: "Open the dashboard",
  },
  {
    id: "2026-12-01-bundle-sets",
    date: "2026-12-01",
    title: "Bundles: one table, and an editor with a live preview",
    body:
      "Bundles are now a table grouped by set, with status and percent off changed right there, one row or many. Opening one shows its real page beside the controls: click something to edit it, format the words, and drag and zoom the photos in its moments for desktop and phone. Scents of a set share their settings, and nothing reaches shoppers until you publish.",
    href: "/storefronts/bundles",
    linkLabel: "Open Bundles",
  },
  {
    id: "2026-12-01-task-page",
    date: "2026-12-01",
    title: "Every task has its own page",
    body:
      "Click a task to open it on a full page: the whole description with numbered steps and working links, notes, and the status, owner, due date and priority beside it. Changes save by themselves, you can post a dated update, and the arrows step through your list. The bell, dashboard, search and morning email now open the task itself.",
    href: "/task-list",
    linkLabel: "Open Task List",
  },
  {
    id: "2026-11-30-key-dates",
    date: "2026-11-30",
    title: "Key Dates: the deadlines we can't miss",
    body:
      "Shows, catalogs, new products and ecommerce campaigns now have a page of their own. Each has a due date, how long the work takes and an owner, and repeats every year. When it's time to start, a task goes on the owner's Task List; emails follow as the date gets close, and the dashboard shows what's due or late until it's done.",
    href: "/key-dates",
    linkLabel: "Open Key Dates",
  },
  {
    id: "2026-11-30-bundle-photos",
    date: "2026-11-30",
    title: "Choose the photos on a bundle",
    body:
      "On Bundles, upload photos or pick them from the Image Library, drag them into order, and set when each one shows: always, while the bundle is coming soon, once it is on sale, or between two dates. Click a piece to change the photo it has under What is included.",
    href: "/storefronts/bundles",
    linkLabel: "Open Bundles",
  },
  {
    id: "2026-11-29-monthly-plan",
    date: "2026-11-29",
    title: "Plan the month with Sage",
    body:
      "Ask Sage to plan next month. She reads the key dates, how many customers are current, at risk and churned, and what sold in that month last year, asks a few questions, and writes a plan: email campaigns for each customer group, blog and social ideas, and website changes. The plan is saved on the new Monthly Plan page, an owner or admin approves it there or on the dashboard, and Sage can then build the drafts from it.",
    href: "/marketing/plan",
    linkLabel: "Open Monthly Plan",
  },
  {
    id: "2026-11-29-support-instant",
    date: "2026-11-29",
    title: "Customer Service is instant, with AI-suggested replies",
    body:
      "Alerts and messages now arrive the moment they happen instead of on a timer: the headphones badge, the notice and its sound, the queue and the open chat all update at once, and your replies reach the customer's chat just as fast. When a customer is waiting, three suggested replies appear above the reply box; click one to use it. With text in the box, Modify this response rewrites it shorter, warmer, more formal, or however you ask.",
    href: "/customer-service",
    linkLabel: "Open Customer Service",
  },
  {
    id: "2026-11-29-sage-email-sequences",
    date: "2026-11-29",
    title: "Sage builds emails and whole sequences; templates get folders",
    body:
      "Ask Sage for an email or a sequence (welcome series, abandoned cart, win-back). It asks a few short questions, shows the plan, and builds the drafts. A sequence lands in its own folder on Email Templates, in send order. Name the photos you want and Sage uses them from the Image Library. You can also file any template in a folder with the folder icon on its card.",
    href: "/templates",
    linkLabel: "Open Templates",
  },
  {
    id: "2026-11-29-reports-starters",
    date: "2026-11-29",
    title: "Reports: ready-made reports, previews and cards",
    body:
      "Create new report now offers six ready-made reports (sales, products, wholesale accounts, storefront orders, D2C shoppers, email blasts) next to describing one to Sage. Either way it opens as a preview on your live numbers, and only you see it until you click Save report. Saved reports show as cards with their headline number and trend; the list button has the table for schedules and deleting.",
    href: "/reports",
    linkLabel: "Open Reports",
  },
  {
    id: "2026-11-29-variance-download",
    date: "2026-11-29",
    title: "Variance report is now an Excel download",
    body:
      "The Variance Report page is gone. On Inventory, click Variance report (top right) to download an Excel file comparing Fishbowl with Point B for every part: a summary, the differences with the biggest gap first, parts that need a look, and all parts. For one product, hover its PB Avail number.",
    href: "/inventory",
    linkLabel: "Open Inventory",
  },
  {
    id: "2026-11-29-purchasing-steps",
    date: "2026-11-29",
    title: "Purchasing is now three steps",
    body:
      "Purchasing reads top to bottom: 1. pick a family, 2. check what to make, 3. see what to order. Each vendor is a card with one Download PO button; Review opens the items, and the ⋯ menu has Print and Copy. Stock figures and the recipe are in the product row you click open, and months of cover, minimums and prices are under Settings.",
    href: "/inventory/purchasing",
    linkLabel: "Open Purchasing",
  },
  {
    id: "2026-11-29-feedback-page",
    date: "2026-11-29",
    title: "Feedback & Testimonials is easier to work through",
    body:
      "The page now opens on what you haven't read yet. Testimonials has its own list with a Copy quote button, you can leave a note for the team on any entry, and feedback can be deleted (it asks you to confirm first).",
    href: "/storefronts/feedback",
    linkLabel: "Open Feedback",
  },
  {
    id: "2026-11-29-task-list-push",
    date: "2026-11-29",
    title: "Task List: pages, push to a teammate, and a morning overdue email",
    body:
      "The Task List now has tabs with counts (Open, Overdue, Due today, Next 7 days, Pushed, Done) and pages of 25, 50 or 100. Hover a task and click the bell to push it to its owner: it goes to the top of their dashboard tasks and lights their notification bell. Anyone with overdue tasks also gets one email each morning listing them.",
    href: "/task-list",
    linkLabel: "Open Task List",
  },
  {
    id: "2026-11-29-customer-service-inbox",
    date: "2026-11-29",
    title: "Customer Service is now an inbox, off the sidebar",
    body:
      "Open Customer Service with the headphones icon at the top right; it is no longer under Storefronts. The page is now an inbox: Waiting, In progress, AI and Resolved on the left, the conversation in the middle, and the customer's details and earlier chats on the right. Press Enter to send a reply. Resolved replaces the archive, with search and 25 chats per page.",
    href: "/customer-service",
    linkLabel: "Open Customer Service",
  },
  {
    id: "2026-11-29-discounts-page",
    date: "2026-11-29",
    title: "Discounts: step-by-step codes, search, and who used each one",
    body:
      "New code now asks one thing per step and shows a summary before you create it. Search codes or filter by Active, Scheduled, Expired or Paused, and click any code to see its settings, usage by store and the orders that used it. Sage also asks one short question at a time now, with buttons to answer.",
    href: "/storefronts/discounts",
    linkLabel: "Open Discounts",
  },
  {
    id: "2026-11-29-dashboard-queues",
    date: "2026-11-29",
    title: "The dashboard shows what needs doing",
    body:
      "Under the sales figures and Do today you now get orders still to enter in Fishbowl, open support tickets, and wholesale accounts waiting for approval, which you can approve or deny right there. A calendar on the right shows what's coming up: tasks due, scheduled social and blog posts, automation emails and promotions. The older widgets are under More detail.",
    href: "/dashboard",
    linkLabel: "Open Dashboard",
  },
  {
    id: "2026-11-29-sage-discounts",
    date: "2026-11-29",
    title: "Sage can create discount codes",
    body:
      "Ask Sage for a discount code from any page. It asks the same questions as the New code form, reads the code back to you, and creates it once you say yes.",
    href: "/storefronts/discounts",
    linkLabel: "Open Discounts",
  },
  {
    id: "2026-11-29-template-library",
    date: "2026-11-29",
    title: "Templates is now a gallery",
    body:
      "Every email template shows as a card with a picture of the real email. Search by name or subject, filter by brand, audience or purpose, and sort by most sent or lowest grade. Cards show which automations send the email, and Preview opens it full size on desktop or phone without opening the editor. Prefer the old table? Use the list button on the right.",
    href: "/templates",
    linkLabel: "Open Templates",
  },
  {
    id: "2026-11-14-demand-overrides",
    date: "2026-11-14",
    title: "Set the forecast by hand, month by month",
    body:
      "Inventory has a new Demand view: expected units for every SKU over the next 12 months. Type over any month to set it yourself, for example for a launch or a promo. Your number is used for projections, status, Purchasing and the dashboard, and it stays until you reset that month or the whole SKU.",
    href: "/inventory",
    linkLabel: "Open Inventory",
  },
  {
    id: "2026-11-14-support-photos",
    date: "2026-11-14",
    title: "Customer Service is now a board",
    body:
      "Customer Service shows every chat in four columns: AI is handling → Sent to a human → Human helping → Issue handled. Drag a card to move it. Before handing a chat to a person, the AI now collects the customer's email and phone. Customers can attach photos, for example of a damaged item. When the AI escalates, everyone gets an alert, and the headphones icon counts the outstanding chats. The AI marks chats resolved itself, and handled chats move to the Archive 12 hours later. In a conversation, Ask if resolved gives the customer Yes / No buttons; Yes closes it and asks them to rate you, and ratings per rep show above the board. Chats now survive a page refresh on both stores.",
    href: "/customer-service",
    linkLabel: "Open Customer Service",
  },
  {
    id: "2026-11-14-reviews-live",
    date: "2026-11-14",
    title: "Customer reviews on product pages",
    body:
      "Every product page on sassyandco.com and redek.io now has a Write a review button and shows approved reviews with an average star rating. Sassy's \"it was delivered\" email also asks for a review. Nothing shows until it's approved in Product Reviews — and only if the customer agreed to be featured.",
    href: "/storefronts/reviews",
    linkLabel: "Open Product Reviews",
  },
  {
    id: "2026-11-14-seasonal-forecast",
    date: "2026-11-14",
    title: "Seasonal inventory forecast",
    body:
      "Products with a year of sales now forecast each month from last year's sales for that month, scaled by their recent trend — so busy springs and slow summers show up instead of one flat number. Hover a product's avg / mo to see its trend, or a month to see expected sales. Purchasing and the dashboard use the same numbers.",
    href: "/inventory",
    linkLabel: "Open Inventory",
  },
  {
    id: "2026-11-14-help-menu",
    date: "2026-11-14",
    title: "Report a bug, and create from anywhere",
    body:
      "This ? menu now has Report a bug (paste a screenshot straight in), What's new, Ask Sage and the user guide. The + next to search starts a new task, email template, social post or blog post from any page.",
  },
  {
    id: "2026-11-14-notification-bell",
    date: "2026-11-14",
    title: "Notification bell",
    body:
      "The bell in the top bar lists your tasks that are due or overdue, inventory to review, new orders, and reviews waiting for approval. Pick what it shows in Settings → Notifications.",
    href: "/settings?section=notifications",
    linkLabel: "Notification settings",
  },
  {
    id: "2026-11-14-profile-photo",
    date: "2026-11-14",
    title: "Profile photo and password",
    body: "Add a photo so teammates can spot you, and change your password, in Settings.",
    href: "/settings",
    linkLabel: "Open Settings",
  },
  {
    id: "2026-11-11-faire-payouts",
    date: "2026-11-11",
    title: "Faire Payouts as journal entries",
    body:
      "Each Faire payout is a numbered journal entry with an Excel download, plus an Entered-in-QBO tick so nothing is keyed twice.",
    href: "/accounting/faire-payouts",
    linkLabel: "Open Faire Payouts",
  },
  {
    id: "2026-11-02-custom-reports",
    date: "2026-11-02",
    title: "Custom Reports",
    body:
      "Ask Sage to build a dashboard of numbers, charts and tables from your data — and have it emailed to you on a schedule.",
    href: "/reports",
    linkLabel: "Open Reports",
  },
];

export const WHATS_NEW_SEEN_KEY = "fmg-whats-new-seen";
/** Fired on window when the What's new page marks everything seen, so the ? dot clears. */
export const WHATS_NEW_SEEN_EVENT = "fmg-whats-new-seen";
