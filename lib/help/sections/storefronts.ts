import type { GuideEntry } from "../types";

/**
 * User guide — Storefronts section (Orders incl. Prebookings, Customer Service,
 * Discounts, Reviews & Feedback, Accounts, Analytics).
 * Written from the actual UI code; keep in sync when those pages change.
 */
export const storefrontsGuide: GuideEntry[] = [
  {
    path: "/storefronts/order-flow",
    title: "Order Flow",
    section: "Storefronts",
    summary: "See live order counts and open the records that need attention across both stores, Faire, MarketTime and Amazon FBA.",
    body: `
## Follow a channel
1. Open **Order Flow** under Storefronts or use **Order flow** on [Orders](/storefronts/purchases).
2. **All five channels** shows how Natural Inspirations (redek.io), Sassy + Co, Faire and MarketTime share the Fishbowl and Point B path. Amazon FBA ships independently. Staff record its sales by settlement period. All paths end with matching the books to the bank.
3. Use **Trace** to follow one route. Each website has a D2C and a wholesale choice. D2C takes payment at checkout. Wholesale billing uses the final Fishbowl order after shipment, by card or approved Net 30.
4. Select a channel or step to open its orders. Search by order reference, retailer PO, Fishbowl SO, Amazon order ID or step. Select the underlined reference to open the order or settlement in a new tab. Expand **How this step works** for the handoff and exceptions.

## Match a website order to Fishbowl
Website Customer POs start with the sales channel and end with the brand. The portal keeps **NI-1042** and **SASSY-1042** as its order references. The Fishbowl sales order has its own number. Order Flow shows the recorded PO once the sale is matched.

- **D2C-1042-NI** and **D2C-1042-SA** identify retail orders. Keep checkout shipping and add tracking only. Review any additional Point B charges in Fishbowl.
- **B2B-1042-NI** and **B2B-1042-SA** identify wholesale orders. Verify the shipping line against Point B fees plus 25%.

Earlier orders keep their original POs. FMG checks shipment data. LilyPad controls what gets written back to Fishbowl.

## Read the counts
The page refreshes every minute while visible. **Refresh** reads the latest portal data. The Fishbowl timestamp shows when the portal last received a completed sales upload. Refreshing does not run a sync, change an order or collect payment.

- **Orders in view** starts December 1, 2026, including that day and every day since. Shorter ranges use the order date in Central time or the Amazon period end. No filter brings earlier orders back. Unpaid D2C checkout starts, cancelled and archived portal records, and prebooks are excluded.
- **Needs attention** shows staff checks, including unmatched Fishbowl entries, unissued estimates, stock holds, missing tracking and outstanding accounting checks. An unmarked QuickBooks entry needs verification before posting.
- **Waiting** covers routine processing and invoices still within terms. Point B progress is inferred from synced Fishbowl statuses and carton data. Check Point B before resending anything.
- **Check externally** covers steps whose completion FMG cannot confirm, including MarketTime shipment updates, card collection and bank receipt. These checks may already be complete.

Each record has one main step. Received counts, report totals and parallel checks such as MarketTime collection can show the same order again. Use the top totals for unique orders. The bank step shows records marked entered in QuickBooks where available. FMG cannot see the bank statement.

Amazon Payments access is required for settlement counts. The first settlement spans November and December. Only sales posted from December 1, 2026 count in Order Flow. Accounting retains the full settlement. Expand its order list and select an order ID to open Seller Central. Fees, refunds and repeated lines do not add orders. Periods without usable IDs appear separately. Amazon orders outside uploaded reports are unavailable. Faire payment details follow Faire Payouts permissions.

## Find manual work
**Automatic** describes the normal software action. **If enabled** depends on configuration. **Partner** marks work done by Point B or Amazon. **Manual** marks a staff action.

Switch to **Manual work** to see the checks Operations and Accounting handle for the selected route. Counts beside each task cover that step. Use **Needs attention** to narrow the list to flagged records.

Faire and MarketTime imports can show Paid before cash is received. Check the Faire payout or the MarketTime processor transaction or remittance, then match the deposit to the bank.
`,
  },
  // ───────────────────────────────────────────── Orders (list)
  {
    path: "/storefronts/purchases",
    title: "Orders",
    section: "Storefronts",
    summary:
      "Every order from Sassy, NI, Faire, MarketTime and holiday prebooks in one list, with where each one stands (needs Fishbowl, needs tracking, shipped) — plus abandoned carts and archived orders.",
    body: `
## What it's for
One list of incoming orders — D2C and wholesale — from both storefronts, the Faire and MarketTime marketplaces, and holiday prebooks. The main job here is to see which orders still need to go into Fishbowl or still need tracking, and to open an order to act on it.

Visible to owner, admin, user, sales, operations and marketing roles. The old Prebookings page now opens here with the source filter set to **Holiday prebook**.

## What's on the page
Laid out like Products: one toolbar row, then a table.
- A view switch first: **Orders** (real, completed business), **Abandoned carts** (unpaid retail checkouts at least one hour old), and **Archived** (orders taken off the page but kept on file).
- A search box ("Search order #, buyer, email").
- Three filters: status (**All statuses**, **Needs Fishbowl**, **Needs tracking**, **Shipped**, **Cancelled**, each with a count), source (**All sources**, MarketTime, Faire, Holiday prebook, Sassy, Natural Inspirations) and channel (**All channels**, D2C, Wholesale).
- A **Sync all** button (right end of the toolbar) pulls in new MarketTime, Faire and prebook orders right now, all at once, instead of waiting for the automatic sync (every 30 minutes).
- **Order flow** opens the [five-channel flowchart](/storefronts/order-flow) and the list of manual steps.
- The table: Order, Placed, Ship by, Shipped, Channel, Buyer, Items, Total, Status. Click any column heading to sort; click again to flip the direction.
- For Faire, MarketTime and prebook orders the Buyer cell also shows which Fishbowl customer the order will book under (green "→ name"), or an amber **No customer match** flag.
- Under the table: how many are showing and the dollar total of those orders; 25 per page with **Previous** / **Next**.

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
1. Click **Sync all**. It checks MarketTime, Faire and prebooks together.
2. Wait for the spinning icon to stop. A line appears under the toolbar with a result for each, e.g. "MarketTime: nothing new, 6 open on MarketTime · Faire: 2 new orders, 14 open on Faire · Prebooks: nothing new, 3 open". If one of them could not be reached, its part of the line says why and the other two still finish.
3. If it says some "failed to import", tell whoever looks after the integration — those orders did not come in.

Clicking Sync twice is harmless; orders already on the page are not duplicated.

### Fix an order flagged "No customer match"
1. Click the order to open it.
2. In the **Fishbowl customer** box, click **Assign customer**, search, and pick the right Fishbowl customer.

### Work through holiday prebooks
Prebook requests come from the Sassy and NI storefronts — mostly wholesale buyers — reserving holiday product before the season. No payment is taken; the buyer is invoiced on NET 30 terms.
1. Set the source filter to **Holiday prebook**. Each prebook is an order numbered like **3F9A12C0-PREBOOK** — that number is also its Customer PO in Fishbowl.
2. Click a row to see its invoice. Quantities are in single units, the way Fishbowl counts them: a case of 6 mini hand crèmes shows as 6 at $5.00 (the case count is next to the item name).
3. New prebooks come in by themselves about every 30 minutes (or click **Sync all**) and are sent to Fishbowl as an estimate within 15 minutes, under the buyer's matched Fishbowl customer.
4. If the row says **No customer match**, the buyer isn't in Fishbowl yet: open the order and **Assign customer** (or create the customer in Fishbowl first), then **Create Fishbowl estimate**.

Prebooks someone already keyed into Fishbowl by hand are safe: before sending one, the app checks Fishbowl for an SO for the same customer with the same holiday items, and if it finds one it stops and tells you the SO number. Use **Mark manually** on that order instead.

Only prebooks marked New or Contacted come over. Displays go to Fishbowl as their prepack kits, so the Fishbowl total for a display is the sum of its parts rather than the line-sheet price.

### Look at abandoned carts
1. Click **Abandoned carts** in the view switcher.
2. Search by cart ID, name or email, or select a brand. Click a cart ID to see its contents.
3. Cart value includes all carts in the filtered list. Value with email counts only carts with a contact address. A claimed reminder means the recovery job picked it up for sending.

NI and Sassy assign retail order numbers when Stripe confirms payment. Wholesale orders still receive numbers on submission. Carts awaiting payment processing stay out of the abandoned list.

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
- **Syncing only imports.** Sync all adds orders to this page; it never pushes anything into Fishbowl by itself.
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
- A retail checkout started before this change may still have a historical number. Always check payment status before fulfillment.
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
Laid out like Products: one toolbar row, then a table.
- A **Search codes** box, a status filter with counts (**All statuses**, **Active**, **Scheduled**, **Expired**, **Paused**) and a **New code** button at the right end of the toolbar.
- The codes table: **Code**, **Store**, **Discount**, **Status** (with its dates underneath), **Uses**, **Sales**, **Discount given** — click a heading to sort. Under each code it says whether it is one code for everyone or single-use codes; hover a row for a copy button beside the code. Codes limited to certain products show what they apply to; batches show "redeemed / generated".
- Click a row to open the code's detail panel.
- Row buttons: an **On / Off** switch that pauses the code or turns it back on, **Codes** (for single-use batches), **Edit**, and a trash icon to delete.
- Codes are for retail shoppers. Wholesale orders on both stores ignore codes, and wholesale buyers are not shown the code box.
- The table footer totals **Uses**, **Sales** and **Discount given** for the codes shown. Under the table: how many are showing; 25 codes per page.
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
- The reward codes handed out by **Reviews & Feedback** (Store feedback) come from a batch on this page; if that batch is missing, the feedback offer stays hidden on the storefront.
`,
  },

  // ───────────────────────────────────────────── Reviews & Feedback
  {
    path: "/storefronts/reviews",
    title: "Reviews & Feedback",
    section: "Storefronts",
    summary:
      "Everything shoppers tell us in one place: product reviews to approve before they go public, and store feedback (what broke, what they'd change, testimonials you may quote).",
    body: `
## What it's for
Two kinds of customer voice, switched with **Product reviews | Store feedback** at the start of the toolbar (the number beside each is what's waiting):
- **Product reviews** — left on **sassyandco.com/review** and **redek.io/review** (NI) from the order-insert QR code, email links and invoice links. Every review arrives **pending**; only approved reviews whose author allowed featuring may ever be shown publicly.
- **Store feedback** — the short survey in the cart, before checkout, answered for a single-use reward code. It's about the **website**, not products (nobody had received an order yet). **Testimonials** are the entries the shopper agreed to let you share.

The old Feedback & Testimonials page now opens here on Store feedback. Visible to owner, admin, user, sales, marketing and operations roles.

## What's on the page
Laid out like Products: one toolbar row, then a table.
- **Product reviews** toolbar: search ("Search review, name, email, product"), status (**Pending**, **Approved**, **Rejected**, **All**, with counts — it opens on Pending when anything is waiting), store (**Both stores**, Sassy, NI), sort (newest, oldest, lowest or highest rating) and **Review links**.
- Table columns: Review, Rating, Product, Reviewer (blue tick = verified purchase), Store, Received, Status. Pending rows have **Approve** and **Reject** right on the row.
- Click a row to open it: the full review, the reviewer's email, where it came from (Order insert QR, Email link, Invoice link), whether it's a verified purchase, whether they allowed featuring, and **Approve**, **Reject** or **Back to pending**.
- **Store feedback** toolbar: search ("Search answers, name, email, code"), list (**To read**, **Reported a problem**, **Testimonials**, **Read**, **Done**, **Archived**, **All**), store, sort, and **Shopper words** (how many picked each describing word; complaints in red).
- Table columns: What they said (a bug icon marks a problem, a quote icon marks OK to share, a note icon means the team left a note), Ease of use, Shopper, Store, Reward (Used / Not used), Received, Status. Unread rows have **Mark read** on the row.
- Click a row to open it: their answers (**What went wrong**, **What they'd change**, **How the store feels**), the reward code with **Used — open the order**, any team note, and **Mark done**, **Copy quote**, **Add note**, **Archive**, **Delete**.
- Under each table: how many are showing, plus a one-line roll-up (average rating and verified %, or ease of use, rewards used and open problems).

## How to…
### Moderate new product reviews
1. Open **Product reviews** (the page opens there, on Pending).
2. Click a row to read it in full if the preview isn't enough.
3. Click **Approve** for genuine, appropriate reviews, or **Reject** for spam, abuse or off-topic ones. **Back to pending** undoes a decision.

### Get review links for inserts and emails
Click **Review links** and click a link to copy it. Add \`&o=\` and the order id to a link to mark the review a verified purchase. NI's links point at **redek.io**, the new NI store — naturalinspirations.com is still the old Shopify site, which has no review page.

### Work through store feedback
1. Switch to **Store feedback** (it opens on **To read** when anything is unread).
2. Click **Mark read** on a row once read; open it and click **Mark done** once you've fixed or acted on it.
3. **Archive** anything that needs no follow-up. **Move back to To read** undoes Done or Archived.

### Find problems shoppers hit
Pick **Reported a problem** in the list menu and read **What went wrong**. Pass real bugs to whoever maintains the storefront, then **Mark done**.

### Find quotes for marketing
Store feedback → **Testimonials**, open an entry, click **Copy quote** (the shopper's words with their name). For product reviews, use approved reviews whose detail says **May we feature it? Yes**.

### Leave a note for the team
Open a store-feedback row, click **Add note**, type it, click **Save note**. Click an existing note to change it. Shoppers never see notes.

### Delete feedback or a testimonial
Open the row, click **Delete**, read the confirmation (it says what happens to their reward code), then click **Delete**.

## Good to know
- Changes save instantly; if a save fails the error shows at the top. Nothing on this page emails anyone.
- Approving is the gate for product reviews — an unapproved review is never shown, and approval alone isn't enough to feature it.
- **Deleting store feedback can't be undone.** The shopper's reward code keeps working, and they could leave feedback (and earn a code) again. **Archive** is the safe way to clear one out.
- Reward codes come from a single-use batch on **Discounts**; without that batch the storefront hides the feedback offer. Product reviews have no reward.
- Store feedback shows the latest 200 responses.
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
Laid out like Products: one toolbar row, then a table.
- A type switch first: **All**, **Wholesale**, **D2C**. The number on Wholesale is how many applications are waiting for approval.
- Search box ("Search business, contact, email, account #…").
- Wholesale status filter: **All statuses**, **Pending**, **Approved**, **Denied**, with counts (hidden when D2C is selected; choosing a status shows wholesale accounts only).
- Store filter (**All stores**, **Sassy**, **NI**) and rep filter (**All reps**, **Unassigned**, then each rep name).
- Under the table: "Showing X of Y accounts" and how many wholesale approvals are waiting.
- Table: **Account** (business, website, and for wholesale the business type, expected volume and tax ID), **Type**, **Store**, **Contact**, **Rep & group**, **Account #**, **Joined**, **Status**, **Actions**.
- Pending wholesale applications are always listed first.

## How to…
### Assign reps or account numbers to many accounts from a spreadsheet
1. Open **Ask Sage** (bottom right), click the paperclip and attach the file: an Excel or CSV spreadsheet, a photo, or a PDF.
2. Say what it is, e.g. "assign these reps and Fishbowl account numbers". Sage reads the columns and matches each line to an account by its login email, or its business name.
3. Sage shows a card with the counts and asks about any line it wasn't sure of.
4. Click **Review file** to see what's on file beside the new value for every line. To fix something, change it in the "(new)" column (or put No under **Apply?**) and attach the file back to Sage.
5. Click **Apply N changes**. Nothing changes before that click, and **Undo this import** on the card puts it back. Before anything changes, Sage saves a full copy of every record the import will touch; click **Backup from before** on the card to download it. If Undo isn't enough, **Restore from backup** puts every record from that import back exactly as it was, including anything edited since.

Good to know: a blank cell never erases what's on file. It can set the rep, rep group and Fishbowl account number. It cannot approve or deny an account, change payment terms, or add accounts: those are done on this page. These are Sassy and NI storefront accounts only; Fishbowl customers cannot be changed from the portal.

### How wholesale sign-up works now
When a buyer signs up on Sassy or NI and enters their bill-to and ship-to, we look them up among existing Fishbowl customers — by email, then street address, then business name — and ask "Is this you?". When the name on file differs, the question says so ("in our system as X — a different name from Y").
- **They say "Yes, that's us"**: the Account column shows "Says they're FISHBOWL NAME" and the account waits for you. Anyone who knows a shop's address or name could claim it, and linking shows that shop's whole order history, so you check first (below). Until then they're treated as a new shop.
- **Returning shop** (once you confirm): linked to their Fishbowl customer — the Account column shows "→ FISHBOWL NAME". Their past orders and Fishbowl ship-tos appear in their store account. Minimum order **$150**.
- **New shop** (no match, or they say it isn't them): the Account column shows "New shop · not in Fishbowl yet". They can order right away (minimum **$300**), but their orders wait until you approve them.
- Website wholesale defaults to credit card after shipment. After three orders, a buyer may request Net 30. Where billing is enabled, approved Net 30 accounts get a Stripe invoice payable by card or bank, with the saved card as a fallback on the due date. See [Order Flow](/storefronts/order-flow).

### Approve a new wholesale shop
1. Click **Wholesale**, then pick **Pending** in the status filter.
2. Review the business details (website, business type, tax ID).
3. Click **Approve** on the row. A window opens:
   - **They're FISHBOWL NAME** (when the buyer said that's them): shows how their sign-up differs from Fishbowl — buyer, email, phone, bill-to address — each with an **Update Fishbowl** box (ticked; untick any you don't want sent). Their business name is never changed in Fishbowl: Fishbowl and QuickBooks keep the name on file, and the shop sees the name they signed up with on its invoices and past orders. Click **Link to … & update**. If it isn't them, pick **Not them — new shop** or **Someone else in Fishbowl**.
   - **Create in Fishbowl** shows the customer name, the territory (agency and code, worked out from where nearby customers are), and the addresses. Click **Create & approve**.
   - **Already in Fishbowl** — if they are a customer under another name, search and pick them. The same sign-up vs. Fishbowl comparison appears; click **Link to …**.
4. Either way the account is approved, the Account # is filled in, and any orders they placed while waiting go to Fishbowl. Orders from a new shop carry Order Agency NI HOUSE, Order Rep NOT REP ASSIGNED, Order Source WEB, Order Agency Code 100. The window lists what was sent, anything held (for example, Point B short on stock), and which fields were updated in Fishbowl — or, if Fishbowl didn't take an update, what to change by hand.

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
- A date-range switch at the left of the toolbar: **7 days** (default) and **30 days**.
- Traffic tiles: **Unique visitors**, **Pageviews**, **Avg. time on page**, **Button clicks**.
- **Conversions**: **Completed checkouts**, **Revenue**, **Conversion rate**, **Abandoned carts** (with "$X in carts" when there's value in them).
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
- **Completed checkouts** counts paid D2C orders and all wholesale orders (wholesale is on terms, so it counts even if not yet paid). Cancelled orders are excluded. Marketplace sales are excluded.
- **Abandoned carts** are retail checkouts left unpaid for at least one hour. The count excludes tests, cancellations, payments in progress and carts with a later purchase by the same identified shopper at that brand.
- If the page says "Not collecting yet", tracking isn't switched on for the storefronts — ask the admin.
- This page is read-only; nothing here changes the stores.
`,
  },
];
