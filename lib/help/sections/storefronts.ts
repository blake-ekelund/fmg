import type { GuideEntry } from "../types";

/**
 * User guide — Storefronts section (Orders, Prebookings, Customer Service,
 * Discounts, Feedback & Testimonials, Product Reviews, Accounts, Analytics).
 * Written from the actual UI code; keep in sync when those pages change.
 */
export const storefrontsGuide: GuideEntry[] = [
  // ───────────────────────────────────────────── Orders (list)
  {
    path: "/storefronts/purchases",
    title: "Orders",
    section: "Storefronts",
    summary:
      "Every order from sassyandco.com, naturalinspirations.com, Faire and MarketTime in one list, with where each one stands (needs Fishbowl, needs tracking, shipped).",
    body: `
## What it's for
One list of incoming orders — D2C and wholesale — from both storefronts plus the Faire and MarketTime marketplaces. The main job here is to see which orders still need to go into Fishbowl or still need tracking, and to open an order to act on it.

Visible to owner, admin, user, sales and operations roles.

## What's on the page
- **Sync MarketTime** and **Sync Faire** buttons (top right) — pull open marketplace orders right now instead of waiting for the automatic sync.
- A view switcher: **Orders** (real, completed business), **Abandoned carts** (D2C checkouts that were started but never paid — not real orders), and **Archived** (orders taken off the page but kept on file).
- A search box ("Search order #, buyer, email").
- Three filters: source (**All sources**, MarketTime, Faire, Sassy, Natural Inspirations), channel (**All channels**, D2C, Wholesale), and status (**All**, **Needs Fishbowl**, **Needs tracking**, **Shipped**, each with a count).
- The table: Order, Placed, Ship by, Shipped, Channel, Buyer, Items, Total, Status. Click any column heading to sort; click again to flip the direction.
- For Faire/MarketTime orders the Buyer cell also shows which Fishbowl customer the order will book under (green "→ name"), or an amber **No customer match** flag.
- 25 orders per page with **Prev** / **Next**.

### What the Status badge means
- **Needs Fishbowl** — not entered into Fishbowl yet.
- **Needs tracking** — in Fishbowl, but no tracking number recorded yet.
- **Shipped** — a tracking number is on the order.
- **Cancelled** — cancelled order.

## How to…
### Find orders that still need to go into Fishbowl
1. Stay on the **Orders** view.
2. Set the status filter to **Needs Fishbowl**.
3. Click an order row to open it and use **Create Fishbowl estimate** or **Mark manually** (see the order detail page guide).

### Pull in new Faire or MarketTime orders right now
1. Click **Sync Faire** or **Sync MarketTime**.
2. Wait for the spinning icon to stop. A line appears under the header, e.g. "Faire: 2 new orders · 14 open on Faire", or "nothing new".
3. If it says some "failed to import", tell whoever looks after the integration — those orders did not come in.

Clicking Sync twice is harmless; orders already on the page are not duplicated.

### Fix a marketplace order flagged "No customer match"
1. Click the order to open it.
2. In the **Fishbowl customer** box, click **Assign customer**, search, and pick the right Fishbowl customer.

### Look at abandoned carts
1. Click **Abandoned carts** in the view switcher.
2. These are D2C checkouts where payment never completed — useful for win-back, but they are not orders and should not be shipped.

### Find an old or finished order
1. Click **Archived**.
2. Search or filter as usual.

### Archive or restore orders
1. Tick the orders (the box at the top ticks the whole page), or open one order.
2. Click **Archive**. They leave the Orders list and wait under **Archived**.
3. To bring one back, tick it under **Archived** and click **Restore** (or **Restore from archive** on the order).

Orders you archive stay archived, even if Faire or MarketTime still has them open.

### Cancel an order
1. Tick the orders and click **Cancel…**, or open one order and click **Cancel order**.
2. Add a reason if you like (it is kept with the order), then confirm.
3. Do what the box lists as **Still to do yourself**: FMG can't change things outside itself, so void the order in Fishbowl if it was entered, cancel it on Faire or MarketTime, and refund a paying customer.

Once cancelled, FMG won't enter it in Fishbowl, email the customer about shipping, or charge a saved card for it. It shows as **Cancelled** and can be found with the status filter. **Undo cancel** puts it back.

## Good to know
- **Syncing only imports.** Sync Faire / Sync MarketTime add orders to this page; they never push anything into Fishbowl by themselves.
- **Automatic syncs:** Faire and MarketTime are also checked automatically about every 30 minutes.
- **Automatic Fishbowl entry:** new storefront orders are pushed into Fishbowl as estimates automatically (right after checkout, plus a backstop check every 15 minutes). Marketplace orders with a matched customer are pushed the same way. Unpaid D2C checkouts are never pushed. If the 3PL (Point B) is short on stock, the order is held as **Needs Fishbowl** and retried automatically once stock arrives.
- **Automatic tracking:** about every 30 minutes the app checks Fishbowl for shipped cartons and fills in tracking. For storefront orders this also emails the customer a "your order shipped" message (once only).
- Twice a day the app also marks Faire/MarketTime orders that someone keyed into Fishbowl by hand, so their status catches up.
- **Archive and Sync:** a Faire or MarketTime order archived in the September clean-up still comes back on the next Sync if the marketplace calls it open. One you archive, or cancel, stays where you put it.
- The page shows the latest 200 orders.
- Orders never create tasks in the Task List.
`,
  },

  // ───────────────────────────────────────────── Order detail
  {
    path: "/storefronts/purchases/[id]",
    title: "Order detail",
    section: "Storefronts",
    summary:
      "One order as a printable invoice, where you push it into Fishbowl, assign the Fishbowl customer for marketplace orders, check it against Fishbowl, and record tracking.",
    body: `
## What it's for
The full view of a single order (open it by clicking a row on **Orders**). It doubles as a printable invoice / packing document and is where you move the order through its stages: into Fishbowl, then shipped with tracking.

## What's on the page
- **← Purchases** link back to the list.
- Action buttons (top right):
  - **Print** — prints just the invoice section.
  - When the order is not yet in Fishbowl: **Create Fishbowl estimate** (for a marketplace order it reads **Create estimate — [customer name]**) and **Mark manually**. Storefront (Sassy/NI) orders also show a small dropdown of **TEST CUSTOMER #1** / **TEST CUSTOMER #2** — storefront estimates are still in a pilot and book under a test customer.
  - When the order is in Fishbowl: **Undo Fishbowl**.
- **Fishbowl customer** box (Faire/MarketTime orders only) — the Fishbowl customer this order books under, with **Assign customer** / **Change customer** and **Clear**.
- **Fishbowl check** box (Faire/MarketTime orders only) — **Run check** / **Re-check**.
- The invoice: order number and date, channel badge, payment note if not paid, status badge, **Bill to** / **Ship to**, Sales rep, Payment terms, Contact, the **Shipment** section, line items (with UPCs), and totals (Subtotal, Discount, Shipping, Gift mailer, Tax, Total).
- At the bottom: who entered it into Fishbowl and when (or "Not yet entered into Fishbowl."), plus any customer note.

## How to…
### Push an order into Fishbowl as an estimate
1. For a Faire/MarketTime order, make sure the **Fishbowl customer** box shows a customer (assign one first if it's amber — the button is disabled until you do).
2. Click **Create Fishbowl estimate** (or **Create estimate — [customer]**).
3. On success the bottom line reads "Estimate [number] created in Fishbowl by [you] on [date]" and the status becomes **Needs tracking**.

### When it says "Not pushed — Point B is short"
The warehouse doesn't have enough of one or more lines. The card lists the short items. Choose:
- **Push anyway** — create the estimate regardless (you'll ship short or wait).
- **Leave it** — do nothing; the automatic sweep retries by itself once Point B receives stock.

### Record that you keyed the order into Fishbowl yourself
1. Click **Mark manually**. This only stamps the order as entered (with your name and time) — nothing is sent to Fishbowl.
2. If that was a mistake, click **Undo Fishbowl**. Undo only clears the stamp in this app; it does **not** delete anything in Fishbowl.

### Assign or change the Fishbowl customer (Faire/MarketTime)
1. Click **Assign customer** (or **Change customer**).
2. Type at least two letters and press Enter or click **Search** — it searches active Fishbowl customers.
3. Click the right customer. If none match, create the customer in Fishbowl first, then search again.
4. You can only change the customer before the order is in Fishbowl.

### Add tracking by hand
1. In **Shipment**, pick a carrier (USPS, UPS or FedEx) and type the tracking number.
2. Click **Save**. The tracking number becomes a link to the carrier's tracking page, and the status becomes **Shipped**.
3. To fix it later click **Edit**; to remove it click **Clear**.

### Check a marketplace order against Fishbowl
1. In **Fishbowl check**, click **Run check**.
2. It shows the matching Fishbowl sales order and either "Fishbowl matches the marketplace order." or a list of differences (marketplace value vs Fishbowl value), plus whether Point B can fill every line.

### Print an invoice
Click **Print** — only the invoice prints, buttons are hidden.

## Good to know
- **Saving tracking emails the customer.** For Sassy/NI orders, saving tracking sends the customer their "your order shipped" email (only once, even if you edit it later). For Faire orders it tells Faire the order shipped instead. Normally tracking is filled in automatically from Fishbowl, so you rarely need to type it.
- Editing the tracking number doesn't change the original ship date.
- Each Fishbowl search and **Run check** briefly uses one of the limited Fishbowl license seats — that's why the check only runs when you click it.
- An unpaid D2C order shows "Checkout started but not paid…" in place of addresses — it's an abandoned cart, not a real order.
`,
  },

  // ───────────────────────────────────────────── Prebookings
  {
    path: "/storefronts/prebookings",
    title: "Prebookings",
    section: "Storefronts",
    summary:
      "Holiday prebook requests from the Sassy and NI storefronts — what each buyer reserved, totals across them, and a simple status to track follow-up.",
    body: `
## What it's for
Buyers reserve holiday product on the storefronts before the season. This page lists every request, who to contact, what they asked for, and an estimated value, so the team can follow up and convert them. No payment is taken on a prebook.

Visible to owner, admin, user, sales, marketing and operations roles.

## What's on the page
- **Add prebooking** button (top right) to enter one by hand (e.g. from a phone call or trade show).
- Total tiles for whatever is currently filtered: **Requests**, **HC case packs**, **GS case packs** (with the number of individual sets), **Lip packs**, **HC displays**, **Lip displays**, **Est. total**.
- Search box ("Search buyer, email, phone").
- Status buttons with counts: **All**, **New**, **Contacted**, **Converted**, **Archived**.
- Store dropdown: **Both stores**, **Sassy**, **NI**.
- Table: Business, Contact, Email (click to email), Phone, Requested date, Store, Total, Status.
- Click a row to expand it and see the line items (Product #, Item, Qty, Unit, Amount), the estimated total, and any buyer notes.

## How to…
### Work through new requests
1. Click the **New** status button.
2. Click a row to see what they reserved.
3. Contact the buyer (click their email), then change the row's Status dropdown to **Contacted**.

### Mark a prebook as converted or archive it
1. Use the colored **Status** dropdown on the row and choose **Converted** or **Archived**.
2. It saves immediately (a small spinner shows while saving). If it fails, the old status comes back and an error shows at the top.

### Add a prebooking by hand
1. Click **Add prebooking**.
2. Choose **Store** (Sassy or Natural Inspirations) and **Status**.
3. Fill in **Business name**, **Contact name** and **Email** (required) and **Phone** (optional).
4. Use the + / − counters to set quantities by personality (Mini Hand Crème, Gift Sets, Lip Butters) and the displays.
5. Add **Notes** if useful, check the **Est. total**, and click **Add prebooking**.

### See totals for one store or status
Pick the store and/or status filter — the total tiles at the top recalculate for just those rows.

## Good to know
- Totals are **estimates only**; nothing is charged and nothing is sent to Fishbowl from this page.
- Changing a status does not email the buyer.
- Gift sets sell in case packs of 4, which is why the GS tile shows both packs and individual sets.
- There is no delete — use **Archived** to get a request out of the way.
`,
  },

  // ───────────────────────────────────────────── Customer Service
  {
    path: "/customer-service",
    title: "Customer Service",
    section: "",
    summary:
      "The inbox for the storefront chat — see who is waiting, read any chat, take it over from the AI, reply to the shopper live, and look back through resolved chats.",
    body: `
## What it's for
Shoppers on sassyandco.com and naturalinspirations.com can chat with an AI concierge. Every conversation lands here. You can read what the AI said (and why), and take over a chat to answer the shopper yourself — your reply appears in their chat window within a few seconds.

It is not in the sidebar. Open it with the **headphones icon** at the top right of any page (on a phone: the menu, near Settings). The number on the icon is how many chats a person owns and hasn't finished; it turns amber while someone is waiting.

Visible to owner, admin, user, sales, marketing and operations roles.

## It updates the moment something happens
The headphones badge, the on-screen notice and its sound, the bell, the queue and the open conversation all update as soon as a customer writes or a chat is handed to a person, with no refresh. Your reply shows in the customer's chat the moment you send it, and theirs shows here just as fast. (If the live connection drops, everything still updates on a short timer, as it used to.)

## AI help with your reply
- **Suggested replies** — when a customer is waiting on a person, three ready-made replies appear above the reply box, each taking a different approach (for example apologise and check, or ask for the order number). Click one to put it in the box, change anything you like, then send. **New ones** writes three different ones. On a chat the AI is still handling, click **Suggest replies** to get them.
- **Modify this response** — with text in the reply box, click **Shorter**, **Warmer** or **More formal**, or type how you want it changed (e.g. "offer to send a replacement") and press Enter. The box is rewritten; nothing is sent until you send it.
- The AI only knows what is in the chat and the team's notes. It is told not to invent order details, tracking or policies, and not to promise refunds or dates, so check anything factual before sending.

## What's on the page
Three parts, side by side:
- **Left — the queue.** A search box and four tabs: **Waiting** (the AI handed these to a person and nobody has taken them; longest wait first, amber number), **In progress** (someone on the team has it), **AI** (the AI is answering), and **Resolved** (every finished chat, newest first, 25 per page with Previous / Next at the bottom). Each row shows who it is, what they first asked, how long ago, the store, and tags such as **Refund**, a camera when they sent photos, an order number when the chat led to an order, a star rating, and who has it.
- **Middle — the conversation.** The transcript with the reply box under it. Before you pick a chat, this area shows how many customers are waiting plus chat results for the last 30 days (chats, added to bag, ordered after chat, paid revenue) and each rep's customer rating.
- **Right — the customer** (on wide screens): email and phone with copy buttons, the store, when the chat started, the page they were on, any order from the chat, their rating, and **Earlier chats** from the same shopper, which you can click to open.

In the transcript: the customer is on the left, AI and team replies on the right (team replies are green with the staff name), and amber **Note** entries are internal. Under AI replies, **Show what the AI looked up** reveals the exact product/order information it used.

## How to…
### Answer a shopper who is waiting
1. Click the headphones icon, then the **Waiting** tab.
2. Click the conversation and read it.
3. Type in the reply box and press **Enter** (Shift+Enter makes a new line), or click **Send**.
4. Sending takes the chat from the AI — it moves to **In progress**, is assigned to you, and the AI stops answering it.

### Take a chat without replying yet
Open it and click **Take it** (or **Take over** if the AI still has it).

### Leave a note for the team
Click **Note** above the reply box, type, and press Enter. It appears in amber and is never shown to the shopper.

### Finish a conversation
- **Ask if resolved** sends the customer a Yes / No question. Yes closes the chat and asks them to rate you; No keeps it with you. Whatever is typed in the reply box is used as the question.
- **Mark resolved** closes it straight away. It moves to **Resolved**.

### Give a conversation back to the AI
Click **Back to AI**. The AI resumes answering that shopper.

### Find an old conversation
Open the **Resolved** tab and type a name, email, phone number or a word from the outcome in the search box. Use the arrows at the bottom to page through. **Reopen** brings a resolved chat back and assigns it to you.

### Figure out why the AI said something wrong
Click **Show what the AI looked up** under its reply. If the data it looked up was empty or wrong, the product info needs fixing; if the data was right, the AI made it up.

## Good to know
- Before handing a chat to a person, the AI collects the customer's email and phone.
- When the AI hands a chat over, everyone who can open this page gets an alert, and it sits in the notification bell until someone takes it.
- The AI resolves chats on its own too, and chats left idle are reviewed hourly. If a customer writes back within 12 hours of a resolution, the same chat reopens.
- The queue and the open conversation refresh automatically every few seconds — no need to reload.
- To close the open conversation, click the **X** at its top right, press **Esc**, or click it again in the queue.
- Opening a conversation marks it read. The address bar holds a link to the open conversation that you can share with a teammate.
- Which store you see follows the **All / NI / Sassy** switch at the top right of the page (on a phone: at the top of the menu), the same one the rest of the site uses.
- Replies go to the chat widget only — nothing is emailed from this page.
`,
  },

  // ───────────────────────────────────────────── Discounts
  {
    path: "/storefronts/discounts",
    title: "Discounts",
    section: "Storefronts",
    summary:
      "Create and manage discount codes for the Sassy and Natural Inspirations storefronts, including product-specific codes and batches of single-use codes, and see how much each is used.",
    body: `
## What it's for
Discount codes shoppers type at checkout on the two storefronts. Checkout only accepts codes that are active and inside their date window. (This is not the same as the Promotions page.)

Visible to owner, admin, user, sales, marketing and operations roles.

## What's on the page
- Summary tiles: **Active codes**, **Uses**, **Spent**, **Discount given** — for the whole store, whatever the list is filtered to.
- A **Search codes** box, and status buttons with counts: **All**, **Active**, **Scheduled**, **Expired**, **Paused**.
- A **New code** button (top right).
- The codes table: **Code**, **Discount**, **Status**, **Dates**, **Uses**, **Spent**, **Discount given** — click a heading to sort. Codes limited to certain products show what they apply to; batches show a **Single-use** tag and "redeemed / generated".
- Click a row to open the code's detail panel.
- Row buttons: a checkbox that pauses/activates the code, **Codes** (for single-use batches), **Edit** (pencil), and a trash icon to delete.
- 10 codes per page.
- The brand switch in the top bar filters the page: picking Sassy or NI shows that store's codes plus codes for both stores, and the usage numbers switch to that store.

### Status
**Active** (on and in its window), **Scheduled** (start date is in the future), **Expired** (end date has passed), **Paused** (switched off).

## How to…
### Create a simple code (e.g. 15% off)
**New code** asks one thing per step; **Next** moves on and **Back** returns.
1. Click **New code**.
2. **Code** step: type the code (e.g. GLOWUP15), pick the store (**Sassy**, **NI** or **Both**), and leave **One code** selected.
3. **Discount** step: choose **% off** or **$ off** and enter the amount (or click one of the quick amounts).
4. **Products** step: leave **Whole order**.
5. **Limits** step: optionally set **Minimum order**, **Uses per customer**, **Starts** / **Ends** and an **Internal note** — or leave it all blank.
6. **Review** step: check the summary (**Change** on any line jumps back to it), then click **Create code**.

### Have Sage create a code
1. Open **Ask Sage** (bottom right of any page) and ask for a discount code.
2. Answer its questions one at a time — click one of the answer buttons under each question, or type a short reply. They're the same ones as **New code**: code, store, what it gives, which products, limits and dates, and whether you want single-use codes.
3. Sage reads the code back. Say yes and it's created; it appears in the table straight away and works at checkout unless you asked for it paused.

### Make a free-shipping code
1. In **New code**, on the **Discount** step choose **Free shipping only** (the Products step is then skipped).
2. Or choose % off / $ off and tick **Add free shipping too** to waive shipping on top of it.

### Limit a code to certain products, or give a free item
1. On the **Products** step choose **Certain products**.
2. Narrow it with **Brand**, **Collection** and **Product title** (each narrows the next; leaving one empty means "all"). A sentence underneath tells you how many products qualify.
3. Optionally set **Apply to at most** N items per order.
4. For a free product, choose **Free item** on the Discount step — you must then pick products, otherwise you can't continue (it would make the whole cart free).

### Create a batch of single-use codes (e.g. for influencers)
1. In **New code**, on the **Code** step choose **Single-use codes** (only available when creating).
2. The code becomes the batch name. Enter **How many to generate now**.
3. Finish the steps and click **Create batch**.
4. On the row, click **Codes** to see them: **Copy available** copies unused codes, **Download CSV** exports all of them with status, and **Generate** adds more.

### See who used a code
Click the code's row. The panel shows its settings, usage (split by store when it runs on both), and the **Orders** that used it — click an order to open it. **Edit**, **Pause** / **Activate**, **Codes** and **Delete** are at the top of the panel.

### Find a code
Type in **Search codes** (matches the code, its note, and what it gives), or click a status button such as **Expired**.

### Pause or reactivate a code
Click the checkbox at the right of the row (or **Pause** / **Activate** in the code's panel). It switches right away.

### Edit a code
Click **Edit** (pencil). The same steps open with the code's answers filled in; click any step to jump to it, then **Save changes**.

### Delete a code
Click the trash icon, read the warning, then click **Delete code** (or **Delete batch**).

## Good to know
- **Deleting can't be undone.** Shoppers can no longer use the code; deleting a batch removes every generated code, including redeemed ones. Past orders keep their discount. Pausing is the safe alternative.
- Dates follow your local day: a start applies from midnight, an end lasts through the whole day. Leave dates blank for an always-on code.
- Uses, Spent and Discount given come from storefront orders that used the code. For unique batches, Uses is the number of codes redeemed.
- The reward codes handed out by **Feedback & Testimonials** come from a batch on this page; if that batch is missing, the feedback offer stays hidden on the storefront.
`,
  },

  // ───────────────────────────────────────────── Feedback & Testimonials
  {
    path: "/storefronts/feedback",
    title: "Feedback & Testimonials",
    section: "Storefronts",
    summary:
      "Feedback shoppers leave about the storefront itself (in the cart, in exchange for a reward code) — what broke, what they'd change, and which entries may be quoted.",
    body: `
## What it's for
In the cart, before checkout, shoppers can answer a short survey about the website and get a single-use reward code. This page collects those answers. These are reviews of the **store/website**, not of products (nobody had received an order yet). Product reviews live on **Product Reviews**.

Visible to owner, admin, user, sales, marketing and operations roles.

## What's on the page
- Tiles: **To read** (responses nobody has read yet), **Problems to fix** (shoppers who said something broke and it isn't marked done), **Ease of use** (average out of 5), and **Rewards used** (how many reward codes turned into an order, and the %). Click **To read** or **Problems to fix** to open that list.
- **How shoppers describe the store** — how many picked each describing word; complaints are in red.
- A search box ("Search answers, name, email, code"), a store picker (**Both stores**, Sassy, NI — it changes the tiles too) and a sort picker (newest, oldest, lowest or highest rating).
- Lists: **To read**, **Reported a problem**, **Testimonials** (feedback the shopper agreed to let you share), **Read**, **Done**, **Archived**, **All**. The page opens on **To read** when there's anything unread.
- Each entry shows who it's from, the store and when, its status, the star rating, **Reported a problem** if they hit one, **OK to share** or **Internal only**, the words they picked, their answers (**What went wrong**, **What they'd change**, **How the store feels**), and the reward code with **Used — open the order** or "not used yet".
- Buttons on each entry: **Mark as read**, **Mark done**, **Copy quote** (only on entries that are OK to share), **Add note**, **Archive** and **Delete**.

## How to…
### Work through new feedback
1. Open **To read**.
2. Read each entry. Click **Mark as read** once read, or **Mark done** once you've fixed or acted on it.
3. Click **Archive** for anything that needs no follow-up. **Move back to To read** undoes Done or Archived.

### Find problems shoppers hit
Click the **Problems to fix** tile (or the **Reported a problem** list) and read the **What went wrong** answers. Pass real bugs to whoever maintains the storefront, then **Mark done**.

### Find quotes for marketing
Open **Testimonials**. Click **Copy quote** on an entry to copy the shopper's words with their name, ready to paste. Only entries tagged **OK to share** may be quoted publicly.

### Leave a note for the team
Click **Add note**, type it, click **Save note**. Click an existing note to change it. Shoppers never see notes.

### Delete feedback or a testimonial
1. Click **Delete** on the entry.
2. Read the confirmation — it shows whose feedback it is and what happens to their reward code — then click **Delete**.

### See whether the reward offer is paying off
Check the **Rewards used** tile — it shows how many people who left feedback then bought with their code.

## Good to know
- **Deleting can't be undone.** The shopper's reward code keeps working, and because the entry is gone they could leave feedback (and earn a code) again. **Archive** is the safe way to clear an entry out of the way.
- Status changes and notes save instantly; if a save fails the error shows at the top.
- Nothing on this page emails the shopper.
- The reward codes come from a single-use batch on the **Discounts** page. If that batch doesn't exist, the storefront hides the feedback offer.
- The page shows the latest 200 responses.
`,
  },

  // ───────────────────────────────────────────── Product Reviews
  {
    path: "/storefronts/reviews",
    title: "Product Reviews",
    section: "Storefronts",
    summary:
      "Moderate product reviews customers leave on each storefront's /review page — approve, reject, or send back to pending.",
    body: `
## What it's for
Customers review products on **sassyandco.com/review** and **naturalinspirations.com/review** — reached from the QR code on order inserts, email links and invoice links. Every review arrives **pending** and is moderated here. Only approved reviews whose author allowed featuring may ever be shown publicly.

Visible to owner, admin, user, sales, marketing and operations roles.

## What's on the page
- Tiles: **Reviews**, **Avg. rating**, **Awaiting moderation**, **Verified purchases**.
- Search box ("Search review, name, email, product"), status tabs (**Pending** — the default, **Approved**, **Rejected**, **All**) and a store dropdown (**Both stores**, Sassy, NI).
- Each review shows its status, stars, title and text, the product (or "Product not specified"), the reviewer, where it came from ("via insert QR", "via email link" or "via invoice link"), and tags: **verified purchase** (left from a real order link) and **may feature** (author agreed to be featured).
- Buttons: **Approve**, **Reject**, and **Back to pending** (once it's been decided).

## How to…
### Moderate new reviews
1. Open the **Pending** tab (the page opens there).
2. Read each review.
3. Click **Approve** for genuine, appropriate reviews, or **Reject** for spam, abuse or off-topic ones.

### Undo a decision
Click **Back to pending** on the review, then decide again.

### Find reviews you can use in marketing
Open **Approved** and look for the **may feature** tag. Without it, don't quote the review publicly.

### Start collecting more reviews
Share the review links, e.g. **sassyandco.com/review?src=insert** or **naturalinspirations.com/review?src=insert**, on order inserts.

## Good to know
- Changes save instantly; nothing is emailed to the reviewer.
- Approving is the gate — a review that isn't approved is never shown. Approval alone isn't enough to feature it; the author must also have allowed featuring.
- There's no incentive or discount attached to product reviews (unlike Feedback & Testimonials).
`,
  },

  // ───────────────────────────────────────────── Accounts
  {
    path: "/storefronts/accounts",
    title: "Accounts",
    section: "Storefronts",
    summary:
      "Every customer account from the Sassy and NI storefronts (D2C and wholesale) — approve or deny wholesale applications, and set rep, rep group and Fishbowl account number.",
    body: `
## What it's for
Everyone who has signed up on either storefront — D2C shoppers and wholesale buyers. For wholesale, this is where applications are approved or denied and where the Fishbowl account number is recorded. For any account, you can assign a sales rep and rep group. (This is separate from the Customers section.)

Visible to owner, admin, user, sales and operations roles.

## What's on the page
- Search box ("Search business, contact, email, account #…").
- Type buttons: **All**, **Wholesale**, **D2C** (with counts).
- Wholesale status buttons: **All**, **Pending**, **Approved**, **Denied** (hidden when D2C is selected; choosing a status shows wholesale accounts only).
- Store dropdown (**All stores**, **Sassy (sassyandco.com)**, **NI (naturalinspirations)**) and rep dropdown (**All reps**, **Unassigned**, then each rep name). A counter shows "X of Y".
- Table: **Account** (business, website, and for wholesale the business type, expected volume and tax ID), **Type**, **Store**, **Contact**, **Rep & group**, **Account #**, **Joined**, **Status**, **Actions**.
- Pending wholesale applications are always listed first.

## How to…
### Approve a wholesale account
1. Click **Wholesale**, then **Pending**.
2. Review the business details (website, business type, tax ID).
3. Click **Approve** on the row. The status chip turns green **Approved**.
4. Type their Fishbowl customer number in the **Account #** box ("Fishbowl #") and press Enter.

### Deny an application
Click **Deny** on the pending row.

### Revoke or restore wholesale access
- For an approved account, click **Revoke** (it becomes Denied).
- For a denied account, click **Approve** to restore access.

### Assign a rep and rep group
1. Click into the **Rep** box on the row and type a name (suggestions from earlier entries appear as you type).
2. Do the same in the **Rep group** box.
3. Press Enter or click away — it saves then. Press Esc to cancel your typing.

### Find accounts with no rep
Choose **Unassigned** in the rep dropdown.

## Good to know
- Rep, Rep group and Account # save when you leave the box (or press Enter) — there's no Save button. Clearing a box and leaving it removes the value.
- Approving, denying or revoking does **not** send the customer an email from this page — let them know separately if needed.
- D2C accounts show default values (rep "admin", rep group "NI House") until someone types a different value; those defaults are only shown, not stored, unless you edit them.
- D2C accounts have no approval — their Status just reads "Customer".
`,
  },

  // ───────────────────────────────────────────── Analytics
  {
    path: "/storefronts/analytics",
    title: "Analytics",
    section: "Storefronts",
    summary:
      "Website traffic and checkout numbers for the Sassy and NI storefronts over the last 7 or 30 days.",
    body: `
## What it's for
A quick read on how the storefront websites are doing: visitors, pageviews, time on page, clicks, completed checkouts, revenue, conversion rate and abandoned carts. The data comes from the storefronts' own tracking, not Google or Shopify.

Visible to owner, admin, user, sales, marketing and operations roles.

## What's on the page
- Time window buttons: **7 days** (default) and **30 days**.
- Traffic tiles: **Unique visitors**, **Pageviews**, **Avg. time on page**, **Button clicks**.
- **Conversions**: **Completed checkouts**, **Revenue**, **Conversion rate**, **Abandoned carts** (with "$X recoverable" when there's value in them).
- **Traffic over time** chart.
- Ranked lists: **Top pages**, **Top buttons**, **Devices**, **Top referrers** (the site each visit came from, counted once per visit) and **Campaigns** (visits that arrived on a link tagged with utm_source / utm_campaign).
- The numbers are shoppers only: visits from the team, the Website editor and local development are left out, and checkouts count Sassy and NI storefront orders, not Faire or MarketTime. Days are Central time. To keep your own browser out of the numbers, open each store once with ?notrack=1 on the end of the address (?notrack=0 undoes it); arriving at a store from this portal does it automatically.

## How to…
### See one store only
Use the brand switch in the top bar (Sassy, NI, or both). The whole page reloads for that store.

### Compare this week with the month
Click **7 days**, then **30 days**.

### Check how many carts were abandoned
Look at the **Abandoned carts** tile. To see the actual carts, go to **Orders** and choose **Abandoned carts**.

### See which pages or buttons get attention
Scroll to **Top pages** and **Top buttons**.

## Good to know
- **Conversion rate** = completed checkouts ÷ unique visitors for the chosen window.
- **Completed checkouts** counts paid D2C orders and all wholesale orders (wholesale is on terms, so it counts even if not yet paid). Cancelled orders are excluded. With both stores selected, marketplace (Faire/MarketTime) orders on the Orders page may be included in these counts.
- **Abandoned carts** are D2C checkouts started at least an hour ago and never paid.
- If the page says "Not collecting yet", tracking isn't switched on for the storefronts — ask the admin.
- This page is read-only; nothing here changes the stores.
`,
  },
];
