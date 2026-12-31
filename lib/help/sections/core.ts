import type { GuideEntry } from "../types";

/**
 * User guide: Dashboard, Daily Sales Log, Task List, Customers (wholesale +
 * D2C, list and detail pages) and Settings.
 */
export const coreGuide: GuideEntry[] = [
  {
    path: "/studio",
    title: "Studio",
    section: "",
    summary: "Create emails, social posts, Higgsfield briefs, blog posts and website sections with Sage. Review a saved version together.",
    body: `
## Start a design
Choose Natural Inspirations or Sassy+Co, select a format, describe the job and choose **Create with Sage**. Include the audience, real offer, product and desired result. Ask Sage to adapt a design to another format to get a separate draft. To start by hand, pick a tile under **Start from scratch**.

## Build an email
Sassy+Co email styles use one hot pink Shout hero. Choose **Chat** or **Fact** on a text block, **Pick** on a quiz button, or **Pair** on adjacent products. Verify the character and printed tagline for the exact SKU. Use **Alternate subjects** to try another joke.

New Natural Inspirations emails use the NI style in React Email. Choose the playbook under **NI email style** and give Sage a brief. Ask for a rebuild to update an existing design, or choose Classic to keep its original styling. Two adjacent **Pair** product spotlights form a row. Use **Block style** on text for a scent line, a step, an ingredient or a signoff. **Alternate subjects** lets you swap the inbox subject.

For NI review, check the phone and desktop previews, offer and mailing address. Add a note for Brooke, then request review. Studio checks product photos, links, stock and prices at submission and approval. Only an owner or admin can approve. Version history keeps earlier drafts. Approval does not send email.

Ask Sage for a new standalone email from Dashboard, Chat or any other page. If you have Studio access, the draft goes to Studio by default. A private Chat proposal needs your confirmation before it is shared. To create directly in Email Templates, ask Sage to save it in Email Templates. Sequences and automations keep their own workflows.

Sage looks up product photos and verified shop links. The preview appears as Sage builds the email. You can minimize it, switch to a phone view or open the saved draft. A preview alone is temporary. Check the subject, scent, size, alt text and destination before requesting review. On the canvas add a **Hero** for an opening line or a **Product spotlight** to pair a real photo with a description and button. **Email preview** uses the Templates renderer. Edit design, copy and merchandising notes under the brand’s **Email** skill in Brain.

New drafts use React Email. Choose a heading, body, hero or product spotlight and click **Format copy** to edit emphasis. Choose **Email preview** to see the desktop and phone layouts. An approved React Email design opens in Templates as an HTML copy. Keep the Studio original for visual edits. For editable Templates blocks choose **Templates blocks** under **Email layout** before review. Older designs retain this option.

## Write a blog with Sage
Ask for an NI journal article or a Sassy+Co blog post from any page. With Studio access, Sage starts a fresh Studio draft by default. In a private Chat, confirm the proposal to save it. To use the original writer, explicitly ask Sage to use the Blog Posts editor.

Choose **Article preview** to read the draft on desktop or phone. Open **Alternate titles** to swap a headline. Choose a paragraph and **Link a phrase** to add a link readers will see. **Cover and search details** holds the cover, alt text, purpose, slug, description, excerpt and tags. For NI, the purpose sets the journal category.

**Sources and review notes** stays with the team. Check the linked evidence, photography and product details before approval. Download the Markdown draft or HTML body from Studio. Approval allows a separate draft copy in Blog Posts. Scheduling and publishing still happen there.

## Create social posts
Ask Sage for a social post in either brand. New drafts use Studio unless you explicitly request the original Social Media editor. One slide creates a post. Add slides for a carousel. Choose **Preview both platforms** to check the Instagram and Facebook captions with the shared images.

Check photo origins and label spelling. An approved feed design with original photography or designed slides can be copied to Social Media as a draft. AI images need manual disclosure on both platforms. Reels are storyboards for a video editor. No credits are spent and no posts are published by saving or approving.

## Studio skills in Brain
Open **Brain → Skills** and select **Email**, **Blog** or **Social** under Natural Inspirations or Sassy+Co. Select **Edit skill** to change the instructions or add brand notes. Choose **Save draft**. Sage keeps the current version until the owner approves your changes.

## Team designs
Right-click a card, press Shift+F10 or use its three-dot button to duplicate, copy a link, request review, archive or delete. Archived designs and Trash are separate from All. Restore either as a draft. These actions affect the shared Studio design and leave published copies alone. For approved work, **Publish…** opens the appropriate editor for confirmation. Use **Open in Templates…** for emails.

## Edit together
Select a block on the canvas and edit its fields. Reorder blocks by dragging or with the arrows. Use **Save draft** before leaving. **Ask Sage** saves the design first and sends the selected block and design ID. Sage reads the current version and leaves a new editable draft. **Version history** shows edits and feedback. Use an older version as your draft to restore it, then save. If someone saved first, save your changes as a copy or load the latest version.

## Photos and websites
For an AI image, choose reference photos, a crop and a scene. **Review in Higgsfield** opens the generation controls. Check the cost before generating. Studio reviews the brief. Choose **AI Images** in the Studio photo picker to check a result and move it to the shared Image Library before using it. Anyone with the file link can see a moved photo. A website design adds or edits one Sassy banner, NI statement or image and text section on a supported page. The preview shows that section. Check the complete layout in Website.

## Review
**Request review** freezes the saved version in the team’s **In review** queue. An owner or admin opens it to approve or request changes with a note. **Reopen for editing** removes approval for future use. Sage can read feedback and revise editable drafts but cannot approve. An approved design can be copied to a separate email, social or blog draft, or applied to a Website draft. The original editors handle final checks, scheduling and publication. Studio approval never sends anything or replaces the existing publishing approvals.
`,
  },
  {
    path: "/chat",
    title: "Chat",
    section: "",
    summary: "See who is online, message teammates privately, create groups or boards, and collaborate on open support tickets.",
    body: `
## Direct messages and groups
Choose a teammate under **Direct messages** to message them, even when offline. **New group** creates a private conversation with you and at least two selected teammates. Membership is fixed. Type normally to send a message or choose **Reply** to quote a specific one. Press Shift + Enter for a new line on desktop. Private chats briefly show who is typing. Unsent text stays private.

Below **Direct messages**, click your own name or photo to open **My chat**. Only you can see the notes, files and product links you send there. Choose the three dots beside your name to change your status, add a note or set a return date. Online means a visible portal tab checked in within 85 seconds. Away, Busy and PTO stay visible until you change them or your return date begins in Central time.

The sidebar badge counts conversations with unread messages and disappears at zero. Only customer service chats trigger other portal alerts.

## Private messages with Sage
Choose **Sage** under **Direct messages** and type normally. Sage can look up information across the apps you have permission to use. For example, ask Sage to check product availability, prepare a Studio draft or turn a decision into a task. Review the proposed changes and choose the action button to apply them. Cancel to leave the app unchanged. Proposals expire after 20 minutes.

The conversation stays in your own Sage DM history. Open the clock icon to revisit a chat or the pencil to start a new one. Your DM text stays out of team search and Sage Usage. Usage counts and costs still appear there. Anything you confirm in a shared app follows that app’s visibility rules. The separate **Ask Sage** panel elsewhere in the portal has its own history and usage log.

## Finding messages and files
Choose **Chat tools** below your own profile. Use **Search** for a SKU, a person or a phrase. Narrow the results by conversation or sender. **Files** lists attachments from conversations you can access. Select a result to open the original conversation.

Type **@** and choose a teammate to mention them. **Mentions** stays in Chat. Use the **Thread** icon at the top right of a message to keep follow-ups together. Find discussions again under **Threads**. The bookmark saves a message privately under **Saved**. To pin a message for everyone in that conversation, open its three dots and choose **Pin to conversation**.

## Reactions, edits and files
Choose the smile next to any message, including your own. Click a reaction again to remove yours. Use the three dots on your message to edit or delete it. Deleting removes the original, attached files and reactions. Replies stay in the conversation. Only the requester can remove a Sage post. Customer replies keep their original record.

Use the paperclip, drag and drop or paste a screenshot. Attach up to five files, 50 MB each. Images, video, audio, Office documents, PDF, CSV, text and ZIP are supported. Files upload when you send. In support, staff files go in **Team note**. Reactions on tickets are internal too.

## Tasks and products
Choose **Task** for a new task or the list icon at the top right of a message to start with that text. On smaller screens, use the three dots. Try **/task Review the new display** or **/schedule Check product photos**. Choose a teammate and due date or set a weekly, monthly, quarterly or yearly schedule. Check the first date before saving. Task List is shared, so review any private details. Manage schedules in **Task List → Repeating**.

Choose **Product** or try **/product/102-00-07** or **/product agave pear**. Choose a result to add its link to your draft. You can add more products and a note before sending. Product cards use the current catalog and require Products access. Support keeps product tools in team notes.

## Message boards and Sage
Choose **New board** to create a discussion visible to everyone on the FMG team. Choose the reply arrow to quote a message. **Ask Sage** (or start with @Sage) prepares a private preview using that board’s last 15 messages, the selected message and approved Brain guidance. **Post as Sage** shares that response under Sage’s name with credit to the requester. Previews expire after 15 minutes. Sage does not join private conversations or support tickets through this feature.

## Sage product projects
In your Sage DM, choose **Product project** or enter **/project** with instructions. Try “Prepare five lifestyle images for Agave Pear hand wash, rewrite the description and prepare a review task for Brooke.” On a board, use **Sage project**. Select the SKU, check the photos, crop, count and reviewer, then choose **Draft with Sage**. This requires access to Products and AI Images.

You can edit the private draft or ask Sage to revise it. **Save privately** keeps your changes under **My saved projects** in your Sage DM or the board where you started. **Review in Higgsfield** shows the paid request before generation. **Share with Studio** sends the brief, copy and reference photos to a shared draft for review. **Review task** opens a separate confirmation before creating a shared task. The catalog stays unchanged.

## Support
Every open ticket from either store appears under **Support**, even after someone takes it. This is the same conversation as Customer Service. **Team note** stays internal. **Customer reply** has a separate draft. Review it, then choose **Send to customer** to reply as yourself and take the ticket. **Close ticket** removes it from Chat for everyone after confirmation. Find resolved tickets in **Inbox**. Reopening a ticket brings it back here.
`,
  },
  {
    path: "/brain",
    title: "Brain",
    section: "",
    summary: "Review FMG’s shared brand guidance, strategy, examples and creative skills with Sage.",
    body: `
## Find a skill
Under **Skills**, choose Natural Inspirations or Sassy+Co and then **Email**, **Blog**, **Social**, **Product copy · Shoppers** or **Product copy · Wholesale**. Each Email skill covers art direction, copy and merchandising. Open a section and choose **Edit this section**, or choose **Edit skill** to work through everything. Save the draft, then ask the owner to choose **Approve for Sage**. The owner can return a brand skill to the original version. **Shared skills** holds Higgsfield photography and catalog planning.

## Review product copy
Ask Sage for shopper or wholesale copy, or both. Give the product name or number. Sage checks FMG details and uses the matching brand skill. Review the proposed wording next to the current wording. Confirm any flagged facts before approving. Each destination has its own draft. Only the storefront publishing button changes live product fields. Other versions stay separate for handoff.

## Review a topic
Open **Brain** below Task List. Choose a section, then a topic. Starter text is a proposal. **Interview with Sage** starts a new chat with the displayed text for that review. Ask one question at a time and finish with a replacement draft. The chat does not save edits or approve anything.

## Save or approve
Use **Edit draft** to make a change, then **Save draft** to share it with staff. Keep confidential customer details and passwords out. **History** lets you open a previous version in the editor. Only the owner can approve or pause a topic. A new draft leaves the existing approved version active until replaced or paused.

Approved guidance is available to staff Sage chat. Sage’s Higgsfield briefs also use approved company, product standards, photography and matching brand guidance. Skills describe how to work and cannot add new app actions, change access or publish anything.`,
  },
  {
    path: "/apps",
    title: "Apps",
    section: "",
    summary: "Search the tools available in your sidebar by name or task.",
    body: `
Open **Apps** below Brain, type a name or task such as “Higgsfield”, or select a section. Choose a result to open the usual page. **Show all apps** clears both filters when a search has no results. Apps follows your sidebar permissions and leaves the original navigation in place.`,
  },
  /* ───────────────────────────── Dashboard ───────────────────────────── */
  {
    path: "/dashboard",
    title: "Dashboard",
    section: "",
    summary:
      "One tab per person, and you land on yours: Julie (CEO: Today and the team's load), Brooke (creative), Blake (operations: the full dashboard) and Karen (customer care).",
    body: `
## One tab per person
There are four views: **Julie · CEO**, **Brooke · Creative**, **Blake · Operations** and **Karen · Customer care**. Everyone sees only their own. Staff without a view of their own get the one for their role (marketing gets Brooke's layout, operations and sales Karen's, owners Julie's, admins the full dashboard).
Blake alone has a switcher across all four. Picking someone else views the **whole app** as them: their dashboard, their sidebar and menus, and only the pages their role can open (others send him to their home page). To go back, pick **Blake** in the switcher on the Dashboard. It lasts for that browser tab only. Anything he approves or changes is still done as him, and most pages still load data as him; the dashboard itself loads as them. His own pinned report tiles are hidden while viewing as someone.
- **Julie** — Today (below), then **Who's carrying what** (open, late and due-this-week tasks for each person, to see where to delegate) and her own tasks.
- **Brooke** — her tasks this week, social posts that failed, the content calendar (emails, social, blog, promos, content and key dates), next month's marketing plan, posts waiting on approval, the Asset Library and shortcuts to the creative pages.
- **Blake** — the full dashboard described under "What's on the page".
- **Karen** — open support tickets, orders to enter in Fishbowl, wholesale shops, reviews and customer refunds to decide, her tasks, tasks and key dates on the calendar, and shortcuts to the inbox, orders, accounts and reviews.

## Today (Julie's tab)
Six lines, always in the same order: **Sales**, **Marketing**, **Approvals**, **Accounting** (owners and admins), **Inventory** and **Customer service**. Each says **All set** or what is waiting. The badge at the top counts the things that need you, and the line above it says where to start.
- **Review** opens the work under the line: approve or send back posts and next month's marketing plan, approve or deny new wholesale shops, reviews and customer refunds, mark commissions paid, or see who is waiting in Customer service.
- A line folds shut once it is cleared. When nothing is left, the page says **You're all caught up**.
- **Sales** is never a to-do. It shows sales for the year so far against last year to the same day, then Wholesale and D2C each with their own change. It turns amber when the year is 5% or more behind, or either channel is 10% or more behind, and its button then opens that channel's sales page (**Why is wholesale down?** / **Why is D2C down?**). Otherwise the button is **See sales**.
- **Inventory** counts products with under 6 weeks of stock; Review opens Inventory filtered to them.
- **Numbers and plans** at the bottom opens the full dashboard underneath Today.

## What it's for
The Dashboard answers "is the business okay right now, and what needs me today?" It is the home page for owner, admin, user, marketing and operations roles. (Sales staff land on Wholesale customers instead.)

Everything on the page follows the **brand toggle** in the top bar (**All**, **NI**, **Sassy**). Switch it to see one brand's numbers; the choice is remembered in your browser.

## What's on the page
- **Greeting and summary line** — "Good morning, (name)", today's date, and a one-sentence read such as "Sales up $X YTD. October pacing to $Y. $Z at stake across N items."
- **Pulse tiles** (four clickable cards):
  - **Sales YTD** — this year's sales to date vs. the same period last year, with a green/red % arrow. Click to open Sales Analysis.
  - **This month** — month-to-date sales, which day of the month it is, and what the month is "on pace for". Click to open Sales Analysis.
  - **Customers** — active wholesale customers, how many are at risk (and what share of the book that is), and new customers this year. Click to open Wholesale customers.
  - **Inventory** — number of SKUs with less than 1.5 months of stock cover (counted on Point B available stock, the same as the Inventory page) ("need reorder" or "all covered"), plus how many are on watch. Click to open Inventory.
  - Under the tiles, one line splits YTD sales into **Wholesale** and **D2C** with each one's change vs. last year.
- **Do today** — at most five ranked "moves", each priced in dollars, with the total "at stake". Today these are rep agencies whose territory is down year-over-year ("Check in: (agency)"); clicking one opens that agency's rep analysis ("Build analysis"). Smaller items are counted but not shown ("these are the five worth your morning").
- **Standing reviews** — beneath the moves: "Review understock" and "Review overstock", each showing a SKU count. Click to open Inventory pre-filtered to that list.
- **Overdue tasks link** — if you have overdue tasks assigned to you, a "N overdue tasks" link appears next to "Do today" and opens the Task List.
- If nothing needs attention you see a green banner: "Nothing needs you today — no sliding territories or stock to review."
- **Full dashboard** — the divider at the bottom expands the detailed widgets (click **Hide detail** to collapse): **Monthly Sales** (monthly table, a Sales/Orders/AOV chart vs. last year, and a year-over-year driver analysis), **Wholesale** and **D2C** (tabs: Sales, Customers, Trends), **Inventory** (Overview, Stock Alerts, By Category), **Asset Library** (Overview, Recent, Third Party) and **Workflow Performance**. Each widget can be collapsed by clicking its header; that choice is remembered in your browser.
- **Blue + button** (bottom-right corner) — opens a menu with **New Task** (creates a task without leaving the page) and **Task Board** (goes to the Task List).

## How to…
**See one brand's numbers**
1. In the top bar, click **NI** or **Sassy** (or **All** for combined).
2. The tiles, moves and widgets reload for that brand.

**Open the daily sales for a month**
1. Click **Full dashboard** at the bottom.
2. In **Monthly Sales**, click any month row in the table.
3. You land on the Daily Sales Log for that month.

**Act on a rep that's sliding**
1. In **Do today**, click the rep agency row.
2. The rep analysis page opens for that agency, showing what's driving the decline.

**Review stock that needs reordering**
1. Under **Standing reviews**, click **Review understock** (or the **Inventory** tile).
2. Inventory opens filtered to understocked SKUs.

**Add a quick task**
1. Click the blue **+** button in the bottom-right corner.
2. Choose **New Task**, fill in the form and click **Create**.

## Good to know
- Sales numbers come from Fishbowl and are refreshed by the daily sync, so today's orders won't appear until tomorrow.
- "Sales YTD" compares the same window both years, so it's fair even early in the year.
- Lapsing and churned accounts deliberately do not appear in "Do today" — automated at-risk/churn emails and rep outreach already handle them.
- Moves under $500 of impact are left out as noise.
- The "overdue tasks" count only includes tasks whose Owner matches your first name.
`,
  },

  /* ─────────────────────────── Daily Sales Log ─────────────────────────── */
  {
    path: "/dashboard/daily-sales",
    title: "Daily Sales Log",
    section: "",
    summary:
      "Day-by-day sales, orders and average order value for one month, with a projection of where the month will land.",
    body: `
## What it's for
The Daily Sales Log shows every day of a month — orders, sales and average order value (AOV) — so you can see how the month is building and where it is on pace to finish. You reach it from the Dashboard: open **Full dashboard**, then click a month in the **Monthly Sales** table. Like the Dashboard, it follows the **brand toggle** in the top bar (All / NI / Sassy).

## What's on the page
- **Back to dashboard** link (top-left).
- **Month title** and a **month stepper** (left/right arrows) to move to the previous or next month. You can't step past the current month.
- A small note showing the date range covered, "from Fishbowl".
- **Daily log** table — one row per day with **Date**, **Orders**, **Sales** and **AOV**, and a **Month to date** total row pinned at the bottom.
- **Daily chart** — bars for each day, with a toggle for **Sales**, **Orders** or **AOV**. A dashed "run rate" line shows the month's average per day (or the average AOV). Hover a bar to see all three numbers for that day.
- **On pace for (month)** panel — projected **Sales**, **Orders** and **AOV** for the whole month at the current run rate, and how many days have elapsed.

## How to…
**Check how this month is tracking**
1. Open the page (it defaults to the current month).
2. Read the **On pace for** panel for the projected month-end total.
3. Compare individual days against the dashed run-rate line on the chart.

**Look at a past month**
1. Click the left arrow in the month stepper until you reach the month you want.
2. Past months show every day in full.

**Find the biggest day of the month**
1. On the chart, switch the toggle to **Sales**.
2. Hover the tallest bar to see its date and totals (or scan the **Sales** column in the table).

**Compare order count vs. order size**
1. Switch the chart toggle between **Orders** and **AOV** to see whether a strong day came from more orders or bigger ones.

## Good to know
- The current month runs from the 1st through **yesterday**. Today is never included, because the daily Fishbowl sync hasn't finished it yet.
- On the 1st of a month (or before the first sync) you'll see "No completed sales yet this month".
- Days with no sales still appear as zero rows so the chart and pace math are honest.
- The pace projection simply stretches the month-to-date run rate across the whole month; it doesn't account for seasonality.
- The page is read-only; nothing here can be edited or exported.
`,
  },

  /* ───────────────────────────── Reports ───────────────────────────── */
  {
    path: "/reports",
    title: "Reports",
    section: "",
    summary:
      "Custom dashboards — KPI tiles, charts, pivot tables and tables over the portal's data — built by Sage, kept live, and optionally emailed on a schedule.",
    body: `## What it's for
Your own reports on anything in the portal (sales, orders, customers, inventory, email, tasks…). Every time you open one it re-runs on today's data — "this month" or "last 30 days" always mean now. Reports are shared with the team, but each person only sees the numbers their role can see.

## The Reports page
- **Cards** (the default): each saved report shows its headline number, how it compares with the period before, a small trend line, the period it covers, and its email schedule. Click a card to open the report.
- **List** (the list button, top right): every report in a table with its owner, email schedule (and next send), when it last went out and when it was last changed. This is where you manage them: **Open**, **Download Excel**, and — on reports you made (or any, for owners/admins) — **Change email schedule** (or **+ Add schedule**), **Pause / Resume emails** and **Delete**. The page remembers which view you chose.
- **Search reports** filters either view.
- **Not saved yet** (only when you have some): previews you opened but haven't saved. Only you can see them; open one to save or discard it. They are removed after 7 days.
- With no reports at all, the page shows the ways to start one instead.

## Making a report
Click **Create new report**. You get two ways to start, and either way you see the report on live numbers before anything is saved:
- **Describe the report you want** — opens a chat with Sage. Say what you want to track and, if you like, when it should land in your inbox (e.g. "Monthly NI wholesale revenue by rep, emailed to me the 1st at 7am"). Sage builds it, gives you a **Preview report** button, and recommends what else to add.
- **A ready-made report** — one click on **Sales overview**, **Product performance**, **Wholesale accounts**, **Storefront and marketplace orders**, **D2C shoppers** or **Email blasts**. They are starting points: once open, change the dates, tiles and charts like any report.

The new report opens as a **preview** with a banner across the top. Only you can see it. Click **Save report** to add it to the team's reports (an email schedule on it starts then), or **Discard** to throw it away.

## On a report
- **Charts over time** have a period picker: choose a range (last 30 days … last 24 months, year to date, last year), then Day / Week / Month / Quarter / Year. It changes only your view; the report's owner can click **Save as default**.
- **Click any bar, point or slice** to open the detail drawer: the number, change vs the period before, its share of the chart, what made it up (e.g. which products or customers), the records behind it, and **Ask Sage to analyze this**.
- **Refresh**, **Excel** (every widget as its own tab), **Email me a copy** (sends you the report email now).
- **Schedule email**: every day, weekdays, weekly or monthly at a time (Central, on the quarter hour), to any team members, Excel attached if you like. Untick "Sending is on" to pause; **Remove schedule** stops it.
- **Ask Sage to change it**, **Sage recommends** → **Get recommendations** → **Add**, and each widget's **⋯** menu (move, width, chart type, remove). Click the title to rename.

## How reports look
Set by the business, the same on every report: money is $x,xxx (whole dollars), months read Jan-26, quarters 2026 Q1, and charts use the brand colours (FMG navy and gold; Natural Inspirations green and Sassy raspberry when a series is a brand). Sage also follows the business's report rules (e.g. revenue counts only sales, orders only paid ones) — they aren't changed per request.

## Good to know
- Only the report's creator or an owner/admin can change, schedule or delete it.
- Scheduled emails only go to FMG team members and use the creator's access.
- Needs migration 20261031000000; until it's applied nothing saves.`,
  },

  /* ───────────────────────────── Key Dates ───────────────────────────── */
  {
    path: "/key-dates",
    title: "Key Dates",
    section: "",
    summary:
      "Deadlines that can't be missed (shows, catalogs, new products, ecommerce campaigns), each with when to start, when it's due and who owns it.",
    body: `
## What it's for
Each key date is entered once and repeats every year. The page works out **Start by** and **Due** from the day itself, how long the work takes, and (for campaigns) how many days before the day everything has to be ready.

Every staff role can see the page and mark a date done. Only an owner or admin can add, change or delete one.

The list has a search box and Group, Owner and Status filters. Click a key date to open it on its own page: this year's start, due and day on the left, the rule (owner, group, the day, how long the work takes) on the right. Changes there save on their own, like a task: words a second after you stop typing, a number or a date when you leave its box. **New key date** opens a blank page; click **Add key date** once it has a name.

## What happens on its own
- On the **Start by** date, a High priority task goes on the owner's Task List with the due date and checklist. Finishing that task marks the key date done, and the other way around.
- On weekdays at 7 AM Central the owner is emailed when the work starts and 30, 14, 7, 3, 1 and 0 days before it's due. With no owner, the emails go to the owner accounts, and every weekday once it's late.
- Start, due and event days are on the dashboard calendar with a red dot. Key Dates is not in the sidebar: open it at /key-dates, from a key date on the dashboard calendar, or by asking Sage.
- Sage plans around these when planning a month, and can tell you what's coming up.

## How to…
### Update many key dates at once from a spreadsheet, photo or PDF
1. Open **Ask Sage** (bottom right), click the paperclip and attach the file: an Excel or CSV spreadsheet, a photo, or a PDF.
2. Say what it is, e.g. "here are next year's show dates and owners". Sage reads the columns and matches each line to a key date by name.
3. Sage shows a card with the counts and asks about any line it wasn't sure of.
4. Click **Review file** to see what's on file beside the new value for every line. To fix something, change it in the "(new)" column (or put No under **Apply?**) and attach the file back to Sage.
5. Click **Apply N changes**. Nothing changes before that click, and **Undo this import** on the card puts it back. Before anything changes, Sage saves a full copy of every record the import will touch; click **Backup from before** on the card to download it. If Undo isn't enough, **Restore from backup** puts every record from that import back exactly as it was, including anything edited since.

Good to know: a blank cell never erases what's on file. Owners and admins only. It can change the date, owner, section, kind, lead times, checklist and notes, and add new key dates (each needs a name and a date). A date in the file marks a placeholder date as confirmed. A year is ignored, because key dates repeat every year. Giving a moving holiday (Mother's Day, Black Friday) a different day turns it into a fixed date; Sage points this out first.

### Add or change one
Click **New key date**, or the pencil on a row. The grey line shows the dates your settings work out to.

### Set the real date for one year
Click the pencil and change **The real day in [year]**. Other years aren't affected.

### Mark it done
Click **Done** once the work has started. **Undo** appears on the row afterwards.
`,
  },

  /* ───────────────────────────── Task List ───────────────────────────── */
  {
    path: "/projects",
    title: "Projects",
    section: "",
    summary: "Coordinate shared projects, Task List work, Chat boards and Studio reviews.",
    body: `
## Start a project
Choose **New project**. Add a brief, owner, due date, brand and optional team Chat board. Staff with Task List access can see and edit shared projects. Keep private details in a direct message.

Use a blank project for existing work. The product launch, campaign and trade show templates show the tasks they will create before you save. Each new task appears in Task List. Assignments follow the usual notification settings.

## Organize existing work
Choose **Link existing task** on a project, or open a task and choose **Projects**. A task belongs to one project at a time. Unlinking leaves the task intact. Link recurring work one occurrence at a time. Use the branch icon to flag a task as waiting on another. This flag is advisory. Completion updates the project meter and clears the waiting indicator.

**My work** includes all your open tasks. **Calendar** and **Timeline** include open task deadlines and open projects. Inside a project, use **Board** to change task status and **Activity** to leave a team update. Use **Edit project** to complete, archive or reopen the project. Archiving keeps the linked tasks and designs.

## Work with Sage
In a private Sage chat, ask to plan a team project with owners, dates and tasks. Review the proposal before confirming shared changes. The /project command in Chat still opens a private product brief. Use the Projects button on a team board to link it. Private conversations stay separate.

Use **Sage briefing** on a project to review progress and blockers. With Studio access, use the project’s **Studio** tab to link a design or start a draft with Sage. A saved design also has a **Projects** button in Studio. **Approvals** opens the latest linked designs in review. The existing Studio permissions and approval steps apply. Linking never publishes a design.
`,
  },
  {
    path: "/task-list",
    title: "Task List",
    section: "",
    summary:
      "The team's shared to-do list: create, assign, prioritize and complete tasks, one at a time or in bulk.",
    body: `
## What it's for
The Task List is the shared to-do list for the whole internal team. Every task has a name, status (To Do / In Progress / Done), priority, optional due date, owner, description and notes. It's available to owner, admin, user, sales, marketing and operations roles, and is the home page for operations staff.

## What's on the page
- **Search tasks and notes…** box — filters as you type by name, description and notes.
- **Owner pills** — one per team member (yours is marked "(me)"). Click a name to show only their tasks; click it again to clear.
- **Tabs with counts** — **Open** (everything not Done, the default), **Overdue**, **Due today**, **Next 7 days**, **Pushed** and **Done**. The counts follow the search box and owner pill.
- **Pages** — the list shows 25 tasks a page; the bar under the table has the page numbers and a **Rows** choice of 25, 50 or 100 (remembered). The header checkbox selects the tasks on the current page.
- **Push (bell icon)** — hover a task and click the bell to push it to its owner. A pushed task sits at the top of the owner's dashboard tasks under "Sent to you" and appears in their notification bell, lighting the badge until they open it. It works whatever the due date; the task needs an owner. Click the bell again to take it back. Tick several tasks and use **Push to owners** in the bulk bar to push them together.
- **Morning overdue email** — at 7 AM Central, Monday to Friday, each team member with overdue tasks (due date passed, not Done) gets one email listing them, with a button that opens the Task List on their overdue tasks. No overdue tasks, no email.
- **New task email** — every three hours, anyone who had tasks added to their list by someone else (or by the system) gets one email listing the new ones, with who added each and a link to open it. Nothing new, no email. Tasks you add for yourself are not emailed to you.
- **New task** button (top-right).
- **Repeating** button beside it: the tasks that come round on a schedule (every week, month, quarter or year).
- **Task table** with columns **Task**, **Status**, **Priority**, **Due Date** and **Owner**. Click a column header to sort by it; click again to reverse. Until you pick a column, tasks are sorted In Progress first, then To Do, then by priority (High first), then by due date.
- Each row shows a checkbox, the name (and the start of the description underneath), a **Status** dropdown you can change in place, a priority badge, the due date ("Today", "Tomorrow", "Yesterday" or a date), the owner's initial, and a trash icon on hover.
- Overdue tasks (due date passed and not Done) are tinted red with a warning icon.
- **Bulk action bar** — appears when one or more tasks are ticked.

## How to…
**Create a task**
1. Click **New task** (or **Create task** if the list is empty).
2. Enter a **Task Name** (required). Optionally set **Status**, **Owner**, **Priority** (defaults to Medium), **Due Date**, **Description** and **Notes**.
3. Click **Create**.

**Make a task repeat**
1. Click **Repeating**, then **New repeating task**. (Or tick **Repeats** while creating a task: that task is added now and the repeat starts after it.)
2. Enter the **Task name**. Type {month} or {last_month} to put the month in each task's name, for example "Upload the A/R report for {month}".
3. Under **Repeats** choose how often and which day: a day of the week, or for a month the **first business day**, **last business day**, **last day** or a set day.
4. Under **Due** choose **The day it appears**, **Some days later** or **By a day of that month**.
5. Pick an **Owner** and **Priority**, add the steps under **Description**, and click **Save**.

The task is added to the list early in the morning on its day, and its owner gets it in the new-task email. In the **Repeating** list, the pencil changes a repeating task, the pause button stops it for now, and the trash icon deletes it. Tasks already on the list stay. Business days are Monday to Friday and skip the US federal holidays (New Year's Day, Martin Luther King Jr. Day, Presidents' Day, Memorial Day, Juneteenth, Independence Day, Labor Day, Columbus Day, Veterans Day, Thanksgiving and Christmas, on the day each is observed). So when the 1st is New Year's Day, the first business day is the next working day. One is set up already: **Commissions**, in four steps (below).

**Steps.** A repeating task can be one job done by several people in turn. While adding or changing one, click **Split into steps**. For each step, type what is done, pick who does it, and pick when it is due: by a business day of the month (business day 3), by a day of the month (the 15th), by the end of the month (its last business day), or some days after it appears. The arrows change the order. On the rule's day every step is added as its own task for its own person, with its own due date, and each task says which step it is and what comes before and after. Commissions runs this way each month: Julie uploads the A/R report (business day 1), Blake builds the commission report (business day 3), Julie pays the reps (business day 5), and Julie enters it in QuickBooks (end of the month).

**Read or edit a task**
1. Click anywhere on the task's row. It opens on its own page, with the full description (numbered steps, bullets and working links) and its own web address you can share with **Copy link**.
2. Change the status, owner, due date or priority on the right. Each change saves by itself.
3. Click the name to change it, or **Edit** beside **Description** or **Notes & updates**. It saves as you type; there is no Update button. Start lines with "1." or "-" to make a list.
4. Use the arrows at the top to go to the previous or next task on the list you came from. **Task List** takes you back with your filters still on.

**Post an update on a task**
1. Open the task and type in **Write an update…** under the notes.
2. Click **Post update**. It's added to the end of the notes with your name and the date and time.

**Push a task from its page**
1. Click **Push to [owner]** on the right. **Take back the push** undoes it.

**Mark a task done or in progress**
1. Use the **Status** dropdown on the row and pick **To Do**, **In Progress** or **Done**.
2. It saves immediately. Done tasks move to the **Done** tab.

**Update many tasks at once**
1. Tick the checkbox on each task you want. Hold **Shift** while clicking a checkbox to select every task between it and the last one you clicked. The checkbox in the header selects all visible tasks.
2. In the dark bulk bar, use **Status…**, **Priority…**, **Owner…** (including **No owner**) or the **Due** date picker. Each change applies right away to all selected tasks. **clear** removes the due date from all of them.
3. Click the **X** at the right of the bar to clear your selection.

**Delete tasks**
1. For one task: hover the row and click the trash icon, then **Delete task** to confirm.
2. For several: select them, click **Delete** in the bulk bar, then **Delete task** to confirm.

**See just your own tasks**
1. Click your name in the owner pills at the top.

## Good to know
- There is no Save button on the list or on a task's page — changes save as you make them.
- Deleting a task is permanent and cannot be undone.
- Selections only apply to tasks you can currently see; if a filter hides a ticked task, it's left out of bulk actions.
- Owners are the named team members in the app. Accounts without a first name (for example subscribers) don't appear as owners.
- Orders from the storefronts, Faire or MarketTime never create tasks automatically.
- The "overdue tasks" link on the Dashboard counts tasks whose Owner matches your first name.
`,
  },

  /* ──────────────────────── Wholesale customers ──────────────────────── */
  {
    path: "/customers",
    title: "Customers",
    section: "Customers",
    summary:
      "Search, filter and export the wholesale customer list, and email or enroll selected customers in bulk.",
    body: `
## What it's for
Customers is one page for both kinds of customer. The **Wholesale / D2C** switch at the start of the toolbar chooses which list you see; it opens on Wholesale. Switching starts the list afresh (filters and ticked rows clear), because the two lists have different columns and filters. The choice is kept in the address bar, so a bookmark or shared link opens the same list. The rest of this entry covers Wholesale; see **Customers: D2C** for the shopper list.

This is the list of every wholesale (retail store) customer from Fishbowl, with their status, rep agency, last order and yearly sales. Use it to find an account, build a filtered list (for example "at-risk customers in Texas"), export it to a spreadsheet, or email a group. It's available to owner, admin, user and sales roles, and is the home page for sales staff.

The list follows the **brand toggle** in the top bar: choosing **NI** or **Sassy** shows only customers who have bought that brand.

## What's on the page
- **Search customer…** — matches customer name, customer ID, state, agency code or rep name.
- **Status** button — a multi-select of **Active**, **At Risk** and **Churned** with counts; leave everything unticked for **All**.
- **Filters** button — opens a second row of filters (the button shows how many are active):
  - **All channels** / **All agencies** dropdowns
  - **All states** (multi-select with search)
  - **Any spend** — lifetime spend buckets (Less than $1k, $1k–$5k, $5k–$25k, $25k–$100k, $100k+)
  - **Any last order** — Ordered in last 30/60/90 days, 6 or 12 months, or No order in over 12 months
  - **Any email status** — Email bounced, Unsubscribed / complained, New email on file, No email on file, Invalid / likely typo, Role address (info@, sales@…), Last campaign didn't send
  - **Has open order** — customers with a live estimate or an order still in progress in Fishbowl
  - **Repeat customers only** — more than one lifetime order
  - **Clear** — resets all of these filters
- **Export** (download icon) — choose columns, then **Download CSV**.
- **Customer table** — Customer (ID and name, with an email warning chip if relevant), Agency (and rep), Status, State, Last Order, Last $, and sales for 2026, 2025, 2024 and 2023. Click **Customer**, **Last Order**, **Last $** or a year header to sort. Default sort is most recent order first.
- **Previous / Next** — 25 customers per page.
- On a phone the table becomes cards.

**Status meanings:** Active = ordered within 180 days (or has an open order/estimate); At Risk = last order 181–365 days ago; Churned = over a year; No Orders = never ordered.

**Email chips** next to a name flag problems such as "Email bounced", "Unsubscribed", "Spam complaint", "New email on file", "No email", "Invalid email", "Likely typo", "Role address", "Duplicate address", "Send failed" or "Send skipped". Hover a chip for details.

## How to…
**Find a customer**
1. Type part of the name, customer ID, agency or rep in the search box.
2. Click the row to open the customer's detail page.

**Export customers to a spreadsheet**
1. Set the search, Status and filters you want.
2. Click the **Export** (download) button.
3. Tick or untick columns under **Pick columns** (name, ID, bill-to and ship-to address, channel, status, sales 2024–2026, last order date, email, phone).
4. Click **Download CSV (N)**. A file named customers_(date).csv downloads.

**Email a group of customers**
1. Tick the checkboxes next to the customers (the header checkbox selects the whole page).
2. To include everyone matching the filter, click **Select all N** in the floating bar.
3. Click **Send Email** and follow the steps in the Send Email window (see "Sending email" below).

**Enroll customers in a workflow**
1. Select customers, then click **Assign Workflow**.
2. Choose **At Risk — Win Back** or **Churned — Re-Engagement**.
3. Click **Enroll N Customers**. Customers already enrolled are skipped.

**Find customers whose email bounced**
1. Click **Filters** and set **Any email status** to **Email bounced**.

## Sending email
The **Send Email** window has two modes:
- **Write a message** — a plain-text email sent from **your own Outlook** (you must connect Outlook first in Settings → Email connection). Enter an optional **Cc**, a **Subject** and a **Message**; type "/" in the message to insert merge fields such as {{firstName}} or {{customerName}}. **Templates** loads a saved subject + body; **Save as template** saves the current draft. A preview shows how it reads for the first recipient. Up to 500 recipients per send.
- **Designed template** — pick a template built in Email → Templates. It is sent in the background from the brand's sending domain (not your Outlook). **Preview** shows the rendered email. Tick **Test run — send every copy to me instead** and enter your address to see each customer's version without emailing anyone. After sending, a progress bar shows sent/failed/skipped counts and a **Stop sending** button.

Click **Send N emails** to send. Each customer gets their own copy; recipients don't see each other.

## Good to know
- Sending email is real and immediate — there is no undo once sent. Use **Test run** for designed templates when in doubt.
- Unsubscribed and suppressed addresses are skipped automatically, as are customers with no email and duplicates.
- Designed-template sends keep running on the server even if you close the window.
- Your selection clears whenever you change page, search or filters. **Select all** is capped at 5,000 customers.
- The CSV export includes up to 5,000 customers and applies search, Status, channel, agency, state, spend and repeat filters plus the brand toggle — but **not** the Last order, Email status or Has open order filters.
- **Assign Workflow** uses the older Workflows feature, which only records the enrollment and is no longer a live sender. For real automated email journeys, use Automations.
`,
  },

  /* ─────────────────────── Wholesale customer detail ─────────────────────── */
  {
    path: "/customers/[id]",
    title: "Wholesale customer detail",
    section: "Customers",
    summary:
      "Everything about one wholesale account: contact and addresses, sales snapshot, full order history with line items, product mix, and email history.",
    body: `
## What it's for
Click any row on the Wholesale customer list to open this page. It pulls together the account's Fishbowl record, orders and sales, and every email sent to them, so you can prepare for a call or check what they buy.

## What's on the page
- **Back to wholesale customers** link, and **previous / next** arrows (top-right) that step to the neighbouring customer alphabetically by name.
- **Header** — customer name, status badge (Active / At Risk / Churned), customer ID, **Channel**, **TTM Trend** (last 12 months vs. the 12 before, as a % up or down) and **Lifetime Revenue**.
- **Banner for lapsing accounts** — At Risk customers show "This customer hasn't ordered in 6+ months"; Churned customers show "This customer hasn't ordered in over a year". Each has **Send Email** (opens your computer's email app) and **Call** (phone link) buttons when contact info exists.
- **Tabs:**
  - **Details** — Contact Information (name, email, phone, and territory Agency / Code / Sales Rep Name from Fishbowl), Account (Channel, Customer Since, Bill To and Ship To addresses), and a Sales Snapshot (Lifetime Revenue, Orders, Avg Order, Last Order, Days Since) with an **Order Activity (Last 24 Months)** chart.
  - **Orders** (badge = lifetime order count) — every order with **Order**, **Placed**, **Completed**, **Channel**, **Items**, **Total** and **Status** (Estimate, Open, Completed, Cancelled). Sortable by most columns, 25 per page with **Prev / Next**.
  - **Sales Analysis** — two tables, **Sales by Fragrance** and **Sales by Product**, with dollars per year, a total, and each item's share of that year.
  - **Emails** — **Campaigns** (default) and **1:1 threads**.

## How to…
**See what's in a past order**
1. Open the **Orders** tab.
2. Click an order row to expand it and see SKU, description, quantity and line total, plus the ship-to city/state.
3. Click **Download** inside the expanded order to save that order's lines as a CSV.

**Export order history**
1. On the **Orders** tab, click **Download this page**.
2. A CSV (all-orders.csv) downloads with every line item for the orders on the current page (up to 25 orders). Page through and download again for older orders.

**Check what campaign emails they've received**
1. Open the **Emails** tab (it opens on **Campaigns**).
2. The top row shows **Sent**, **Opened**, **Clicked**, orders placed within the attribution window, and **Median to order**.
3. The table lists each send as **Blast** or **Automation · step N**, with open/click counts and "Ordered Nd later" when an order followed. A note appears if the address is unsubscribed, bounced or marked as spam.

**Read or reply to your own email conversation with them**
1. On the **Emails** tab, click **1:1 threads**.
2. Click a thread to open it and reply. Only threads in **your** connected mailbox appear; if Outlook isn't connected you'll see a link to Settings → Email connection.

**Reach out to a lapsing account**
1. Use the **Send Email** or **Call** button in the At Risk / Churned banner, or the email/phone links on the **Details** tab.

## Good to know
- This page is read-only — contact details, addresses and territory come from Fishbowl and must be changed there. (Rep and account-number assignment for storefront accounts lives under Storefronts → Accounts.)
- The **Send Email** banner button opens your own email program; it doesn't send through the portal. To send a tracked portal email, select the customer on the list page and use **Send Email** there.
- The header status uses the last completed order only, so a customer with an open estimate can show At Risk here while the list shows Active.
- Previous/next arrows ignore whatever filters you had on the list.
`,
  },

  /* ─────────────────────────── D2C customers ─────────────────────────── */
  {
    path: "/customers/d2c",
    title: "Customers: D2C",
    section: "Customers",
    summary:
      "Search, filter and export direct-to-consumer (online shopper) customers, and email selected shoppers in bulk.",
    body: `
## What it's for
Open **Customers** and click **D2C** in the switch at the start of the toolbar (address: /customers?channel=d2c). The old separate D2C page is gone; links to it land here.

This is the list of individual shoppers who bought directly from the brand websites. Use it to look someone up, build a list (for example "repeat buyers who spent $100+"), export it, or email a group. It's available to owner, admin, user and sales roles.

## What's on the page
It works like the Wholesale list, with a few differences:
- **Search name or email…** — matches shopper name, email or state.
- **Status** — multi-select of **Active**, **At Risk** and **Churned** with counts (none ticked = **All**).
- **Filters** — **All states**, **Any spend** (Less than $50, $50–$100, $100–$250, $250–$1,000, $1,000+), **Any last order**, **Any email status** (same options as wholesale), **Repeat customers only**, and **Clear**. There are no channel, agency or "Has open order" filters for D2C.
- **Export** (download icon) — pick columns (Name, Email, State, Status, Orders, Revenue, Sales 2024–2026, Last Order Date) then **Download CSV**.
- **Table** — Customer (name and email, with an email warning chip if relevant), Status, State, Last Order, Orders, 2026, 2025, 2024, 2023, and lifetime Revenue. Sort by **Customer**, **Last Order** or a year column.
- **Previous / Next** — 25 shoppers per page.

**Status meanings:** Active = ordered within 180 days; At Risk = 181–365 days; Churned = over a year.

## How to…
**Find a shopper**
1. Type their name or email in the search box.
2. Click the row to open their detail page.

**Export a list of shoppers**
1. Set your search, Status and filters.
2. Click **Export**, choose columns under **Pick columns**, and click **Download CSV (N)**.
3. A file named d2c_customers_(date).csv downloads.

**Email a group of shoppers**
1. Tick the shoppers (or tick a few, then **Select all N** in the floating bar to include everyone matching the filter).
2. Click **Send Email**.
3. Choose **Write a message** (plain text from your connected Outlook) or **Designed template** (a template from Email → Templates, sent in the background from the brand's domain). For designed templates, use **Test run — send every copy to me instead** to check first.
4. Click **Send N emails**.

**Email only one brand's shoppers (for example a Sassy eblast)**
1. In the bar at the top of the page, click **Sassy** or **NI** in the brand switch (All · NI · Sassy).
2. The D2C list now shows only shoppers who have bought that brand, and a note above the table says so. A shopper who has bought both brands is on both lists.
3. Tick the header checkbox, click **Select all N**, then **Send Email**. Only those shoppers get it.
4. Click **Show all brands** in the note (or **All** in the switch) to go back to every shopper.
- With the switch on **All**, a send goes to shoppers of both brands.
- Shoppers whose orders have no branded product appear only under **All**.

**Find your best repeat buyers**
1. Click **Filters**, turn on **Repeat customers only** and choose a spend bucket such as **$250 – $1,000**.
2. Sort by **2026** (or another year) to rank them.

## Good to know
- Unlike Wholesale, this list is **not** filtered by the NI / Sassy brand toggle; it always shows all D2C shoppers.
- Sending is immediate and can't be undone. Unsubscribed, bounced, no-email and duplicate addresses are skipped automatically.
- Plain-text sends are limited to 500 recipients; designed-template sends have no cap and keep running if you close the window.
- The CSV export includes up to 10,000 shoppers and applies search, Status, state, spend and repeat filters — but **not** the Last order or Email status filters.
- **Assign Workflow** also appears in the selection bar; it records an enrollment in the older Workflows feature, which no longer sends email. Use Automations for real email journeys.
- Your selection clears when you change page, search or filters.
`,
  },

  /* ────────────────────────── D2C customer detail ────────────────────────── */
  {
    path: "/customers/d2c/[id]",
    title: "D2C customer detail",
    section: "Customers",
    summary:
      "One online shopper's profile: contact info, lifetime value, orders with line items, product mix, and the emails they've received.",
    body: `
## What it's for
Click a shopper on the D2C list to open this page. Use it to answer a customer-service question ("what did I order?"), check a shopper's value, or see how they responded to emails.

## What's on the page
- **Back to D2C customers** link, plus **previous / next** arrows that step to the neighbouring shopper alphabetically.
- **Header** — name, status badge (Active / At Risk / Churned), their ID, **Channel**, **TTM Trend** (last 12 months vs. the prior 12) and **Lifetime Revenue**.
- **At Risk / Churned banner** with **Send Email** (opens your email app) and **Call** buttons when contact info is on file.
- **Tabs:**
  - **Details** — contact info (email and phone are clickable), Channel, Customer Since, Bill To / Ship To addresses, a Sales Snapshot (Lifetime Revenue, Orders, Avg Order, Last Order, Days Since) and a 24-month order activity chart.
  - **Orders** — every order with Order, Placed, Completed, Channel, Items, Total and Status; sortable, 25 per page.
  - **Sales Analysis** — **Sales by Fragrance** and **Sales by Product** by year.
  - **Emails** — **Campaigns** (blasts and automation emails with opens, clicks and any order that followed) and **1:1 threads** (your own Outlook conversations with this shopper).

## How to…
**Look up what a shopper ordered**
1. Open the **Orders** tab.
2. Click the order to expand its line items (SKU, description, quantity, line total).
3. Click **Download** in the expanded order for a CSV of that order.

**Download their order history**
1. On **Orders**, click **Download this page** to save every line item for the orders shown (up to 25 per page).

**See which emails they opened or clicked**
1. Open **Emails** → **Campaigns**.
2. Check the open/click columns and the summary row at the top. A note appears if they unsubscribed, bounced or marked mail as spam — further campaign mail to them is skipped.

**Reply to a shopper's email**
1. Open **Emails** → **1:1 threads**, click the conversation and reply. Requires your Outlook to be connected in Settings.

## Good to know
- The page is read-only; nothing about the shopper's record can be edited here.
- The banner **Send Email** button opens your own email program rather than sending through the portal. For a tracked send, select the shopper on the D2C list and use **Send Email**.
- **1:1 threads** only shows conversations in your own mailbox, not teammates'.
- Previous/next arrows go alphabetically through all D2C shoppers, not your filtered list.
`,
  },

  /* ───────────────────────────── Settings ───────────────────────────── */
  {
    path: "/settings",
    title: "Settings",
    section: "",
    summary:
      "Your profile, email signature and Outlook connection — plus, for owners and admins, team access, the automated-email sender, shared platform logins and brand settings.",
    body: `
## What it's for
Settings is where you manage your own account and, if you're an owner or admin, company-wide settings. Open it from your avatar in the top-right corner → **Settings**. Every signed-in user can reach it.

## What's on the page
A left-hand menu (a row of pills on phones) with two groups:

**Personal** (everyone)
- **Profile** — **Display name** (your first name), your **Email** (read-only) and your **Role** (read-only).
- **Email signature** — plain text appended to emails you send from the portal. Line breaks are kept.
- **Email connection** — connect **Microsoft Outlook** so the portal can send customer email from your own mailbox. Shows **Connected**, **Not connected** or **Needs reconnect**, with **Connect Outlook**, **Reconnect** and **Disconnect** buttons.
- **Password & sign-in** — change your password and turn on **two-step sign-in** (a code from your phone as well as your password).

## Password rules
A password has to have at least 12 characters, with an upper-case letter, a lower-case letter, a number and a special character (such as ! ? # $ or -). It can't contain any part of your name, and it can't be one of your last 10 passwords. The rules tick off in green as you type.
- A password runs out after a year. Settings shows when yours was last changed and how many days it has left.
- After changing it you can't change it again for a day. If you forget it in that time, use **Forgot?** on the sign-in page; that always works.

## Too many wrong passwords
Ten wrong passwords in a row lock that account's sign-in for 30 minutes. While it is locked even the right password is refused, and the sign-in page says how many minutes are left. From the seventh wrong try the page warns how many are left.
- **To get in sooner:** click **Forgot?** on the sign-in page and set a new password from the email. That lifts the lock straight away.
- A correct sign-in sets the count back to zero.

## Removing someone from the team (owners and admins)
When someone leaves, their access has to be gone everywhere within 24 hours.
1. Settings → **Team**, hover over the person's row and click the trash icon.
2. Set **When did they leave, or when were you told?** (it starts at now). The 24 hours run from that time.
3. Click **Remove access now**. Their FMG access goes straight away: their role, their two-step sign-in and their connected Outlook mailbox. Nothing they made is deleted.
4. Their checklist opens: one line for each other system (Microsoft 365, Fishbowl, QuickBooks, Amazon Seller Central, Faire and the rest). Close their account in each one, then mark it **Closed**; if they never had one, mark **Didn't have it**. Each click saves.
- Until every line is marked, an amber strip at the top of Team shows how many are left and how much of the 24 hours remains. It turns red when the 24 hours have passed, and the bell reminds owners.
- **Offboarding records** downloads every offboarding with its times as a spreadsheet file, which is the record to show an auditor.
- You can't remove yourself or an owner. To remove an owner, change their role first.
- **To give someone their access back:** at the top of Team click **Removed people**, then **Give access back** on their row, choose the role (it starts at the one they had) and confirm. They can sign in again straight away with the password they had. Their two-step sign-in and Outlook connection were removed when they left, so they set those up again in Settings. Accounts you closed in other systems are not reopened.

## Access review (owners)
Every 90 days an owner checks that everyone who can sign in still needs to. Settings → **Team** shows a strip at the top with when the last review was signed off and when the next is due; it turns amber when one is due, and the bell reminds owners from two weeks before.
1. Click **Review access**. The list shows everyone who can sign in to FMG or the Rep Portal, their role, when they last signed in (amber if it was 90 days ago or more, or never) and whether two-step sign-in is on.
2. Choose **Keep** or **Remove** for each person. **Keep everyone not yet decided** fills in the rest.
3. Add a note if you want one on the record, then click **Sign off review**.
- **Remove** takes that person's access away as soon as you sign off and opens their offboarding checklist (below). Nothing they made is deleted. You can't remove yourself or another owner here.
- Each sign-off is saved with the list as it was that day. **Past reviews** downloads all of them as a spreadsheet file, which is the record to show an auditor.

## Two-step sign-in
With it on, signing in takes your password and then a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password, Authy all work).
- **Turn it on:** Settings → **Password & sign-in** → **Set up two-step sign-in**. Scan the square code with the app, type the 6-digit code it shows, click **Turn on two-step sign-in**.
- From then on, after your password FMG shows **Enter your code**. Type the code the app shows for FMG.
- **New or lost phone:** ask an owner to reset two-step sign-in on your account, then set it up again.
- **Owners, to reset someone's:** Settings → **Team**, hover over the person's row and click the crossed-out shield, then **Reset**. You must have signed in with your own two-step code first. The person then signs in with just their password and sets it up again in Settings.
- When FMG requires it for the whole team, anyone who hasn't set it up is taken through it the next time they sign in, and it can no longer be turned off. Anyone whose password predates the rules, or has run out, is asked to choose a new one at the same time.

**Company** (owner and admin only)
- **Team** — the list of team members with their roles, a count per role, **Invite Member**, a role badge you can click to change someone's role, and a trash icon to remove someone (see **Removing someone from the team**).
- **Automated email** — choose which connected mailbox sends mail that has no person behind it (automations without an owner, the Fishbowl digest, storefront order notifications).
- **Platforms & logins** — shared logins and links for tools the team uses. **Add Platform**; each card has open-site, copy, show/hide password, edit and delete controls.
- **Brand settings** — for **NI** and **Sassy**: **Display name**, **Primary color** (color picker or hex code) and **Sender name**.

## How to…
**Connect your Outlook so you can email customers**
1. Go to **Settings → Email connection**.
2. Click **Connect Outlook** and sign in with Microsoft in the window that opens.
3. You return to Settings with "Outlook connected." and a green **Connected** pill.

**Fix "Needs reconnect"**
1. Go to **Email connection** and click **Reconnect**, then sign in again.

**Set your email signature**
1. Go to **Email signature**, type your signature and click **Save changes**.

**Change your display name**
1. Go to **Profile**, edit **Display name** and click **Save changes**.

**Change a teammate's role** (owner/admin)
1. Go to **Team** and click the person's role badge.
2. Pick the new role from the dropdown — it saves immediately.

**Add a team member** (owner/admin)
1. Go to **Team** → **Invite Member**.
2. Enter **Name**, **Email** and pick a **Role** (User, Admin, Sales, Marketing, Operations or Investor).
3. Click **Add Member**.

**Choose the automated-email sender** (owner/admin)
1. Go to **Automated email** and click the mailbox to use; it's marked **in use**. **Clear selection** returns to the automatic fallback.

## Good to know
- Profile, signature and brand settings only save when you click **Save changes** (the button is greyed out until something changes). Role changes and the automated-email sender save the moment you click.
- Only Outlook is supported. The portal sends on your behalf; it doesn't read your mailbox. Disconnecting stops you sending portal emails until you reconnect; emails already sent stay on customer records and your Outlook is untouched.
- **Invite Member** only adds the person to the team list — it doesn't send an invitation email or create their login. Ask Blake to set up their sign-in.
- Removing a team member takes away their access to the app. You can't edit or remove yourself or the Owner.
- Role meanings: **Owner** full access; **Admin** manage team and most settings; **User** standard access to everything; **Sales** customers, sales analysis and tasks; **Marketing** marketing tools and content; **Operations** task list, catalog, storefronts and marketing (no sales or financials); **Investor** read-only reports.
- If no automated-email sender is chosen, the oldest connected mailbox is used, and that can change as people connect or disconnect.
- Deleting a saved platform login is permanent.
`,
  },
];
