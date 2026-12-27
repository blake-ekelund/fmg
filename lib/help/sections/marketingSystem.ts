import type { GuideEntry } from "../types";

/**
 * User guide — Marketing section (Social Media, Blog Posts, Website, Image
 * Library, Photography) and the owner/admin System pages (System Handbook,
 * Order Check, Point B Fields, Technical Roadmap, Integrations).
 * Written from the actual UI code; keep in sync when those pages change.
 */
export const marketingSystemGuide: GuideEntry[] = [
  // ───────────────────────────────────────────── Monthly Plan
  {
    path: "/marketing/plan",
    title: "Monthly Plan",
    section: "Marketing",
    summary:
      "The month's marketing plan in one place — email campaigns for current, at-risk and churned customers, blog and social ideas, and website changes — written with Sage, approved by an owner or admin, then built and ticked off.",
    body: `
## What it's for
One plan per month. Sage writes it with you, an owner or admin approves it, and the team works down the list. Sage keeps no memory of past chats, so this page is where the plan lives and what she reads when you come back to it.

Visible to owner, admin, user and marketing roles. Only an owner or admin can approve.

## What's on the page
- The month, with arrows to move to another month, and its status: **Draft · waiting for approval** or **Approved**.
- **This month's goal** and a short summary of the strategy, with a bar showing how much is started and done.
- **Key dates** in the month (holidays, shopping days, order-by reminders).
- Four lists: **Email campaigns**, **Blog posts**, **Social posts**, **Website changes**. Each item shows its date, what it is, the brand, and for emails who it goes to (**Current customers**, **At risk**, **Churned**) and whether it's wholesale or D2C.
- Buttons: **Change it with Sage**, **Approve plan** (owner/admin), and on each list **Build the emails** / **Draft the blog posts** / **Draft the social posts**.

## How to…
### Plan a month
1. Click **Plan [month] with Sage** on this page or on the dashboard card (or just ask Sage to plan next month).
2. Sage first reads the key dates, how many customers are current, at risk and churned, what sold in that month last year, and what's already scheduled. Then she asks up to four short questions.
3. She lays out the plan in the chat. Tell her what to change until it's right, then say **Save it**. The plan appears here as a draft.

### Approve it
An owner or admin clicks **Approve plan** here, or **Approve** on the dashboard card. Changing an approved plan through Sage sends it back to draft.

### Build the drafts
Click **Build the emails** (or the blog / social button). Sage builds each item as a draft, a few at a time, and links it to its line here as **Draft ready**. Nothing is sent or published; you review and send each one from its own page.

### Keep track
- Click the circle on an item to mark it done.
- Hover an item for **Skip** (keeps it, greyed out) or the trash icon (removes it).
- To move a date or reword something, use **Change it with Sage**.

## Good to know
- Customer groups are the same ones the Customers pages use: current = ordered in the last 180 days, at risk = 181–365 days ago, churned = more than a year ago.
- Website items are suggestions. Sage can't edit the storefront; make the change in the Website editor.
- The plan itself sends nothing. Emails still go out from Email Templates or Automations, posts from Social Media and Blog Posts.
`,
  },

  /* ─────────────────────────── Social Media ─────────────────────────── */
  {
    path: "/marketing/social",
    title: "Social Media",
    section: "Marketing",
    summary:
      "Write Instagram and Facebook posts once and send them to the brand's accounts right away or at a scheduled time, plan whole 3x grids, and preview the Instagram profile.",
    body: `## What it's for
This is where every Instagram and Facebook post for Natural Inspirations and Sassy is made and scheduled. A post is written once and goes to the brand's Instagram account and/or Facebook Page. Scheduled posts go out by themselves within about five minutes of their time. Visible to owner, admin, user, marketing and operations.

The brand switch in the top bar filters the list (All, NI, or Sassy).

## What's on the page
- Header buttons: **Preview grid**, **Plan a grid**, and **New post**.
- **Connected accounts** strip: one card per account (Instagram and Facebook for each brand) with the profile picture, handle and follower count. A connected account shows a check badge and the strip says how many accounts are "ready to post". Cards marked **Not connected yet** (dashed) or in amber (broken, with the reason) cannot post. If Meta isn't connected at all, a warning says nothing will post.
- Tabs, each with a count: **Scheduled**, **Drafts**, **Published**, **Needs attention** (failed posts, or posts that went out on only one platform).
- The post list: a thumbnail, the post name (or the start of the caption), brand pill, status pill, a grid badge if the post belongs to a planned grid set, each platform with a green check (posted) or red warning (failed), an external-link icon to open the live post, and the date/time. Failed posts show the error under the name. Click a row to open the post in the editor.
- A checkbox on every row plus **Select all**. Shift-click a checkbox to select a range.

## How to…

### Make a new post
1. Click **New post**. The wizard walks through **Brand**, **Where** (Instagram and/or Facebook), and **Format**: **Designed carousel** (2–10 branded slides), **Designed single image**, or **Your own photos or video**.
2. For a designed post, choose how to start: **Generate with AI**, **From a blog post**, or **Start blank**.
   - **Generate with AI**: pick a purpose (Education, Product spotlight, Launch / new, Community, Seasonal moment, Offer), optionally pick up to 4 products to feature, describe the post, set the number of slides (3–10, carousels only) and click **Generate**. It takes up to a minute.
   - **From a blog post**: pick any of the brand's blog posts (drafts, scheduled or published), optionally add an angle, and click **Generate**. If the article is scheduled, the post is set to go out at the same time.
   - **Start blank**: click **Create** to open the slide builder with the brand layouts.
3. "Your own photos or video" skips straight to **Create**.
4. The post opens in the editor as a draft. Nothing posts until you schedule it or click Post now.

### Schedule several posts at once
1. Open the **Drafts** (or **Scheduled**) tab and tick the posts.
2. In the dark bar at the bottom click **Schedule…** (or **Reschedule…** if any are already scheduled).
3. Pick the day and time of the first one and how they should go out: **All at once**, **One per day**, or **One per week**. They go in the order listed.
4. Click **Schedule N posts**. A progress message shows as each one is scheduled.

Other bulk buttons: **Schedule at their set times** (drafts that already have a date), **Move to drafts** (unschedules scheduled posts), and **Delete**. Deleting removes posts from this list only — anything already on Instagram or Facebook stays there.

### Plan a full Instagram grid
1. Click **Plan a grid**.
2. Choose the kind of set: **Story posts** (Claude designs every post, each with a job in the story) or **One big picture** (one photo split across the squares so the profile shows it whole).
3. Choose **Brand**, **Size** (6, 9 or 12 posts — 2, 3 or 4 rows; 3 rows is usual).
4. For One big picture, choose a photo from our images or upload one (at least 3000 px wide works best). You can also click **Design it** to add text, shapes and more photos, or start from a blank canvas.
5. Under **What's it about?** pick **An idea**, **A blog post**, or **A collection** and type an angle. For story sets, **Suggest 3 ideas** gives options.
6. Under **When** pick the first post date and time (picture sets can be **Spread out** or **All at once** 10 minutes apart). Tick **Also post to Facebook** if wanted. A warning appears if other scheduled posts fall inside those dates.
7. Click **Write the N posts** (or **Split into N posts**). You can close the planner with **Keep working — tell me when it's ready**; a notification brings you back.
8. Review, then **Save as N drafts**. Then click **Schedule all N** to schedule them, or open any of them to tweak first. **See it in Preview grid** shows how the profile will look.

### See how the Instagram profile will look on a future date
Click **Preview grid**. It shows the real Instagram profile plus every scheduled post that will be up by the chosen date (Today, In a week, In a month, Last scheduled post, or any date). Options: **Include drafts that have a date** and **Mark the scheduled posts**. Click a scheduled square to edit it; click a posted one to open it on Instagram.

### Fix a failed post
Open the **Needs attention** tab, click the post, read the reason shown, fix it, and click **Try again now** (or **Retry what failed** if it posted on one platform only).

## Good to know
- Posting and scheduling are live actions: once a post is published it is locked here. Edit or delete it on Instagram/Facebook directly.
- A brand whose accounts aren't connected can still have drafts planned, but they can't post.
- The AI only uses our own images: product photos, the Image Library and the brand's Unsplash photography.`,
  },

  /* ─────────────────────── Social post editor ─────────────────────── */
  {
    path: "/marketing/social/[id]",
    title: "Social Post Editor",
    section: "Marketing",
    summary:
      "Edit one social post — slides, caption, brand and platforms — then schedule it, post it now, or preview it as it will appear in the feed.",
    body: `## What it's for
The editor for a single Instagram/Facebook post, opened from the Social Media list or right after creating a post. Everything you change **autosaves** about 1.5 seconds after you stop (the top bar shows **Saving** / **Saved** / **Not saved**). Saving never posts anything — only **Schedule** or **Post now** does.

## What's on the page
**Top bar:** **Social posts** (back to the list), the post name box ("Name this post" — internal only), the save indicator, **Preview**, **More** (menu), **Schedule**, and **Post now**.

**Second line:** "Posting as [brand] on [Instagram] [Facebook]" — click the brand to switch it, and click a platform pill to turn it on or off. A short status sentence follows, e.g. "Draft — not scheduled yet", "Goes out tomorrow at 9:00 AM", "Posting now…", "Posted …", or "Didn't post — see the reason below".

**Designed posts (slides):**
- Left: the **Slides** strip (up to 10). Hover a slide for **Move up**, **Move down**, **Duplicate** and **Delete**. A warning triangle marks a slide with a problem. **Use my own photos instead** is at the bottom.
- Middle: the selected slide on a canvas. Click anything to edit it; double-click text to type on the slide. Above it: the **Add** menu, **Undo** (Ctrl+Z) and **Redo** (Ctrl+Shift+Z).
- Right: **Design** and **Layers** tabs for the selected item (font, color, highlight, shadow, outline, curved text, photo frame/fit, brightness/contrast/blur, opacity, rotation, align, bring to front/send to back, lock in place, duplicate, delete).
- Below: **Caption**, built from four parts — **Hook** (the first line people see, 150 characters), **Body**, **Call to action**, and **Hashtags** (type one and press Enter). **As posted** shows the final caption with a character count (Instagram max 2,200) and hashtag count.

**Photo / video posts:** a **Type** switch (**Single image**, **Carousel**, **Reel / video**), **Add image** (opens the image library, where you can also upload) or **Upload video** (MP4 or MOV, vertical 9:16 works best, 3 s–15 min), arrows to reorder or remove media, a **Caption** box, and **Design branded slides instead**.

## How to…

### Add things to a slide
1. Click **Add** above the slide.
2. Choose **Text** (Heading, Subhead, Body, Label, or **Ready-made text styles**), **Photo** (**From the library** or **Product photo**), a brand logo or sticker, a **Shape** (Rectangle, Circle, Arch, Line), or under **Slide**: **Change the background**, **New blank slide**, or **New slide from a layout**.

### Schedule a post
1. Click **Schedule**. If anything is wrong, the panel lists "Before it can be scheduled:" problems to fix first.
2. Pick a quick option (e.g. "Tomorrow, 9 AM"), or set **Day** and **Time**. Posts made from a blog post offer "Same time as the blog post".
3. Click **Schedule for …**. It goes out within 5 minutes of that time. The button turns green and shows the time.
4. To change the time, click the green button again. To cancel, use **More → Unschedule** (it returns to a draft).

### Post right now
Click **Post now**, read the confirmation ("This goes live on … right away"), and click **Post now** again. The slides are rendered and sent; results per platform appear with a **View** link.

### Preview before posting
Click **Preview** to see a close mock-up in the Instagram feed and on the Facebook Page.

### Delete a post
**More → Delete post** (drafts and scheduled posts; cannot be undone). For a posted one, the option is **Remove from list** — it stays up on Facebook and Instagram.

## Good to know
- AI-written slides are converted into editable slides the first time the post opens ("Getting the slides ready to edit…").
- Posts made from a blog post show "Made from the blog post" with a link to the article.
- If the brand can't post yet, an amber banner says why.
- Switching a designed post to own photos removes the slides but keeps the caption.`,
  },

  /* ─────────────────────────── Blog Posts ─────────────────────────── */
  {
    path: "/marketing/blog",
    title: "Blog Posts",
    section: "Marketing",
    summary:
      "The blog calendar for sassyandco.com and naturalinspirations.com: start new posts, see what's scheduled, drafted, published or archived, and schedule or archive many at once.",
    body: `## What it's for
Blog posts are written here, given a date, and go live on their brand's website by themselves — the site picks a post up within about five minutes of its scheduled time. Sassy posts appear on the Sassy blog; NI posts appear in the Natural Inspirations Journal. Visible to owner, admin, user, marketing and operations. The brand switch in the top bar filters the list.

## What's on the page
- **New post** button (top right).
- Tabs with counts: **Scheduled**, **Drafts**, **Published**, **Archived**.
- A table: checkbox, **Post** (title, status pill and the /blog/ link), **Brand**, a date column (**Goes live**, **Went live** or **Planned for**), **Tags**, and **Updated**. Click a title to open the editor.
- When posts are ticked, a bar appears with the actions that fit the tab: **Schedule…** / **Reschedule…**, **Unschedule** (Scheduled tab), **Archive** or **Restore to drafts** (Archived tab), **Delete**, and **Clear**.

## How to…

### Start a new blog post
1. Click **New post**.
2. Answer each step and click **Continue**: **Brand** (Sassy or Natural Inspirations), **Audience** (Shoppers, Retail partners, Everyone), **Purpose** (Product spotlight, Ingredient story, Ritual / how-to, Seasonal / gift guide, New arrival / launch, Brand story, News / announcement, Other — for NI this also picks the Journal category), **Title**, and an optional short **Description** (starts as the Google search description; 120–155 characters reads best).
3. Choose how to start:
   - **Generate with AI** — describe the post, then click **Generate**. Claude writes the whole post in the brand format.
   - **Brand template** — click **Create** to start from the format's outline.
   - **Upload HTML** — click **Choose file** and pick an .html file; words and pictures are kept, styling is replaced.
4. The new draft opens in the editor. Nothing is on the website yet.

### Schedule several posts at once
1. On **Drafts** (or **Scheduled**), tick the posts (shift-click for a range).
2. Click **Schedule…** (or **Reschedule…**).
3. Pick the first day and time and **All at once**, **One per day**, or **One per week**, then confirm. They go live in the order listed.

### Unschedule, archive, restore or delete
Tick posts and use **Unschedule** (back to Drafts, dates kept), **Archive** (published posts come off the website; scheduled ones won't go live; restore later), **Restore to drafts** (from Archived), or **Delete** (permanent). Each asks you to confirm.

## Good to know
- If some posts fail in a bulk action, they stay ticked and the error says why.
- To write a social post from an article, open the article and use **Make a social post**.`,
  },

  /* ─────────────────────────── Blog editor ─────────────────────────── */
  {
    path: "/marketing/blog/[id]",
    title: "Blog Post Editor",
    section: "Marketing",
    summary:
      "Write and design one blog post in the brand-locked block builder, set its title, URL, tags, hero image and search description, then save, schedule, publish or archive it.",
    body: `## What it's for
The editor for one blog post. **Saving and publishing are separate:** **Save** (or Ctrl+S) stores your changes without changing whether the post is on the website. The publishing buttons (**Schedule**, **Publish now**, **Unschedule** / **Take off the site**, **Archive**) save the fields **and** change the post's status. There is no autosave here — the toolbar says **Unsaved changes** until you save.

## What's on the page
**Toolbar:** **Blog Posts** (back), brand and status pills, save status, view switch **Edit / HTML / Preview**, **Make a social post**, **Preview on site**, and **Save**.

**Builder (Edit view):**
- Left palette: **Blocks** — Heading, Paragraph, Image, List, Quote, Button, Product, Divider — and **Sections** — Image + Text, Text + Image, Two columns, Gallery, Callout. Click a tile to add it, or drag it onto the post.
- Middle: the post as it will look in the brand format. Click a block to select it; drop image files straight onto the post to upload them.
- Right panel tabs: **Block** (settings for the selected block, with Move up/down, Duplicate, Delete) and **Post settings**.

**Post settings** holds: **Title**; **Publishing** (status sentence, **Publish date & time** in your local time, and the buttons below); **Brand**; **URL** (/blog/…, follows the title until you edit it — changing it on a live post changes the link); **Tags** (on NI the first tag is the Journal category: Ingredient stories, Rituals, New arrivals, or The philosophy); **Search description** (120–155 characters is the sweet spot); **Hero image** (**Library**, **Upload**, **Remove**, or paste a URL); **About this post** (Audience, Purpose, **Team note** — internal only); and **Delete post**.

## How to…

### Schedule a post to go live
1. Open **Post settings** and set **Publish date & time**.
2. Click **Schedule** (it says **Update schedule** if already scheduled). The status reads "Goes live …". The site shows it within about five minutes of that time.

### Publish immediately
Click **Publish now** in Post settings. Once live, **View on site** opens the public page.

### Take a post down
Click **Take off the site** (live post) or **Unschedule** (scheduled post) — it goes back to draft. **Archive** also removes it and files it under Archived.

### Add a photo
Add an **Image** block (or a section with a photo), then in the Block tab use **Library**, **Upload**, or paste an image URL. Fill in **Alt text** (describes the photo for screen readers and Google) and an optional **Caption**.

### Check how it looks
Use **Preview** for an in-app preview of the storefront page, or **Save** then **Preview on site** to open the last saved version on the real site in any status. Anyone with that link can view it, so share it only with the team.

### Turn the article into a social post
Save first, then click **Make a social post**. The Social Media wizard opens on the "From a blog post" step with this article picked.

## Good to know
- Every Sassy post ends with a locked **Shop the story** block; edit its words and link, but it always stays last. Switching brand re-applies the brand's format.
- Older posts written before the builder open in a rich-text editor with a **Switch to the builder** button.
- The **HTML** view shows the code the site receives; edit in the Edit view.`,
  },

  /* ─────────────────────────── Website editor ─────────────────────────── */
  {
    path: "/storefronts/website",
    title: "Website",
    section: "Marketing",
    summary:
      "Edit the Sassy and Natural Inspirations storefront pages — homepage, product page template, policies, header & footer, colors and more — as drafts on the real page, then Publish to put them live.",
    body: `## What it's for
A block editor for the public storefront pages of **Sassy+Co** (sassyandco.com) and **Natural Inspirations** (naturalinspirations.com). You edit the real page in a draft preview; **edits save as a draft automatically** and nothing reaches the live site until you click **Publish**. After publishing, the site picks up the change within a minute. Visible to owner, admin, user, marketing and operations.

## What's on the page
**Top bar:** a store picker, a page picker (grouped, e.g. Main, Shopping, About, Help, Policies, Site-wide — each page is tagged "published" or "unpublished changes"), the page's web address, the save badge (**Saving…** / **Draft saved**), a status (**Live since …**, **Unpublished changes**, or **Not published yet**), **Desktop** / **Phone** view, **Page settings** (panel icon), **Reload canvas**, an open-in-new-tab icon (opens the draft), and **Publish** (reads **Published** when nothing is pending).

Pages include the **Homepage**, **Wholesale homepage**, **Product page template**, **Shop all**, **Our story**, the blog/Journal index, **Contact**, policy pages (Shipping, Returns, Payment terms, Terms of service, Privacy policy), and site-wide pages **Header & footer** and **Colors**. Sassy also has **Find your Sassy quiz**; NI also has Fragrance collections, ExSeed®, ingredient pages, FAQ and **Fragrance collections (words)**.

**Left column:** **Blocks** you can add (click, or drag onto the page), **Widgets** (saved blocks), and **On this page** — the list of blocks; drag to reorder, click to select. A lock icon marks parts the store draws itself (live product grids, product details, the quiz…): you can edit their words but not move or remove them.

**Middle:** the real store page showing your draft. Click any text to type over it; click a block for its floating toolbar (text formatting, link, move, duplicate, hide, colors, save as widget, delete, settings).

**Right panel** (opens from a block's settings or Page settings): **Block** tab (the block's fields, plus **Move up/down**, **Duplicate**, **Hide from site / Show on site**, **Save as widget**, **Delete**, and a **Colors** section) and **Page settings** tab.

## How to…

### Change text or a photo on a page
1. Pick the store and page at the top.
2. Click the text on the page and type. To change a photo, click it and choose one from the image library (or upload).
3. Watch for **Draft saved**. Then click **Publish**.

### Add a new section
Click a tile under **Blocks** (it goes after the selected block) or drag it onto the page. Options depend on the page — e.g. Product row, Image + text, Text, Promo banner, Pull quote, Stats, Callout card, Closing call to action, Newsletter signup, or **Embed** (a video, Instagram post, map, Google Form or countdown).

### Edit the product page template
Choose **Product page template**. It is one layout for every product page: product details are filled from each product (edited in Products); the sections around them are set here and appear on every product. Use **Preview: first product** to view it with a specific product.

### Change site colors
Open **Colors** (Site-wide). Each color is used all over the site. To recolor just one block, select it and use its **Colors** section instead — anything left on **Site color** follows the Colors page.

### Edit the announcement bar or footer
They're on every page, so they're edited once on **Header & footer**.

### Reuse a block on several pages (widgets)
Select a block and click **Save as widget**, give it a name. It then appears under **Widgets** for other pages. Editing a widget changes it on every page using it; **Unlink — make a copy just for this page** breaks the link.

### Undo or roll back
In **Page settings**: **Discard unpublished changes** (back to what's live), **Start over from the original page**, or under **Published versions** click **Load into draft** on an older version, then Publish.

## Good to know
- Hidden blocks stay in "On this page" but don't show on the site.
- The browser warns if you leave while a save is in progress.`,
  },

  /* ─────────────────────────── Image Library ─────────────────────────── */
  {
    path: "/marketing/assets",
    title: "Image Library",
    section: "Marketing",
    summary:
      "Browse, upload and organize the brand photos, logos and graphics used in emails, blogs, social posts and the website, and choose which ones reps can use.",
    body: `## What it's for
The shared home for our images. The same library appears in the image pickers of email templates, blog posts, social posts and the website editor. Visible to owner, admin, user, sales, marketing and operations.

## What's on the page
- Header: **Image Library** (or a folder breadcrumb with a back arrow), **New folder**, and **Upload**.
- **Folders** tiles, including product photo folders (product photos are edited on each product's page, and deleted here).
- **Images** grid with a count, a **Search** box, a filter (**All images**, **Shared with reps**, **Internal only**), and **Select**.
- Each image: hover for **Copy link**; a **Reps** badge means reps can see and use it. Click an image to open its details.

## How to…

### Upload images
Click **Upload** (several at once is fine) or drag photos from your computer onto the page ("Drop to upload"). They go into the open folder, or the general uploads inbox if no folder is open.

### Make a folder
Click **New folder**, type a name, click **Create**. Folders can be nested up to 3 levels. An empty folder shows **Delete this empty folder**.

### Move images into a folder
Drag an image onto a folder tile or breadcrumb, or click **Select**, tap images (or **Select all**) and click **Move to folder**. A panel slides in from the right: pick a folder (search, or **New folder** to make one), then click **Move to …** at the bottom.

### Merge duplicate photos
When the same picture is in the library more than once (saved at different sizes, or uploaded again), click **Select**, tap every copy, then **Merge duplicates**. Click the photo to keep (the largest file is picked to start) and **Merge**. Every product, website page, blog post, email and bundle that used one of the others now uses the kept photo. The others leave the library straight away and are deleted after 30 days, so emails already sent keep their picture until then. Only merge photos that are the same picture, because a merge can't be undone from this page. Product photos can be merged too (by people who can edit the catalog): each product keeps the photo in the same spot with the same photo type, and when a product photo is among the picks, the one to keep must be a product photo. Photos already sent to Faire or MarketTime stay as they are there.

### Choosing a folder when you upload
The **Folder** step of the upload prompt is a browser: pick **Natural Inspirations**, **Sassy** or **Both brands**, then **Products** or **Marketing**, then the folder. A photo put in a product's folder goes on that product's page on the storefront; one put in a fragrance folder goes on every product of that fragrance. **Goes in** under the list shows where the photo will land.

### Add alt text, a name or a description
Click the image. Use the arrows at the top (or the left and right arrow keys) to step to the previous or next photo. Edit **Name**, **Folder**, **Who can use it**, **Description** (notes, usage guidance, photographer) and **Alt text** (describes the image for screen readers), then **Save changes**. Good descriptions help the AI email and blog writers pick the photo.

### Share an image with reps
Open it and set **Who can use it** to **Our team + reps** (or **Our team** for internal only), then **Save changes**. Shared images show on the rep portal.

### Replace an image with a new version
Open it and click **Replace photo**, then **Choose new photo**. The new file takes the old one's place everywhere it is used (products, website pages, saved sections, blog posts, email templates and bundles) and keeps its name, description, alt text, folder and who can use it. The old file is removed from the library and deleted after 30 days, so emails already sent keep their picture until then.

### Delete an image
Open it and check **Where it's used**: the products it's on, and any website page, saved section, blog post or email template that uses it ("Live" means shoppers can see it now). Click **Delete**, then confirm. If it's in use the button reads **Delete everywhere** and removes it from all of those. This cannot be undone. Product photos are deleted here too: a product page only takes a photo off that product, and photos no longer on any product sit in the **Not on any product** folder.

### Delete many images at once
Click **Select**, tap the images (or **Select all**), click **Delete** in the dark bar, then **Delete N** to confirm. This cannot be undone, and any email or blog post using those images will show a broken image. Product photos can't be selected here — delete them one at a time from the image itself, where you can see what uses it.

## Good to know
Moving an image to another folder never changes its link, so emails already using it keep working.`,
  },

  /* ─────────────────────────── Photography ─────────────────────────── */
  {
    path: "/marketing/photography",
    title: "Photography",
    section: "Marketing",
    summary:
      "Browse our Sassy and Natural Inspirations Unsplash photo collections and copy a photo's URL or credit line.",
    body: `## What it's for
Shows our brand photo collections on Unsplash in one place — the same photos the email and blog pickers offer under "Unsplash". It is not in the sidebar; open it at /marketing/photography. Visible to owner, admin, user, sales, marketing and operations.

## What's on the page
- Source cards for each collection or photographer (click one to show only its photos; an icon opens it on Unsplash) with how many photos are available.
- A notice that **Unsplash+ photos don't appear here**.
- **Search descriptions…**, source filter buttons (**All** plus each source), and a photo grid with **Load more**.

## How to…

### Use a photo
1. Click it. The detail shows size and likes.
2. Click **Copy image URL** and paste it into an email or blog image field, and **Copy credit line** to credit the photographer where it appears. **View on Unsplash** opens the original.

### Use an Unsplash+ (paid) photo
Unsplash only shares free photos with other apps. Download it on unsplash.com while signed in to our Unsplash+ account, upload it to the **Image Library**, and give it a title and short description. It then shows under "Ours" in every picker.`,
  },

  /* ─────────────────────────── Amazon Payments ─────────────────────────── */
  {
    path: "/accounting/amazon-payments",
    title: "Amazon Payments",
    section: "Accounting",
    summary:
      "Turn an Amazon settlement report into the journal entry for that period — sales, shipping, fees, advertising, promos, refunds, other, and the deposit total.",
    body: `## What it's for
Each Amazon settlement (roughly every two weeks) becomes one journal-entry row for the books. Owner and admin only.

## Adding a settlement
1. In Seller Central go to Payments → Reports Repository and download the settlement's **Flat File V2** (.txt).
2. On [Amazon Payments](/accounting/amazon-payments) click **Upload** (or drop the file anywhere on the page). Several files at once is fine.
3. Or attach the file to Sage with the paperclip and ask for the journal entry — Sage saves it here too.

Uploading the same settlement again replaces its row; it never duplicates.

## Reading the table
- Columns: **Sales**, **Shipping**, **Amazon Fees** (commission, FBA fulfillment, shipping chargebacks), **Cost of Advertising**, **Promo Rebates** (shipping promotions), **FBA Fees** (inbound transportation plus storage/removal/placement), **Refunded Sales**, **Other** (item promotions, inventory reimbursements, anything new), **Total** = what Amazon deposited.
- Newest period first, 10 per page. Click any column header to sort by it; click again to flip the order.
- Click a row to open that settlement's own page: which settlement lines feed each column, whether it ties to Amazon's deposit, the Fishbowl check, sales by SKU, and **Delete**.

## Exporting
- **Copy for Excel** copies every entry (in the current sort) to paste into a spreadsheet.
- **Download CSV** saves the same thing as a file.
- To remove an entry, click its row and use **Delete** on its page (asks first). Entries are deleted one at a time; re-upload the report to bring one back.

## Asking Sage
Sage can answer questions about saved entries — e.g. "what was our Amazon deposit on Oct 10?", "which period had the highest ad spend?", "total Amazon fees in Q3". Each entry covers a settlement period (start → end date) and was deposited a couple of days after it ends.`,
  },
  {
    path: "/accounting/amazon-payments/[settlementId]",
    title: "Amazon Payment (one settlement)",
    section: "Accounting",
    summary:
      "One Amazon settlement's journal entry, the check against its Fishbowl sales order, sales by SKU, and the original file — with buttons to create the Fishbowl estimate, re-upload the file or delete the entry.",
    body: `## What it's for
The page for a single settlement, opened by clicking its row on Amazon Payments. Use it to check the entry ties to Amazon's deposit, see whether the matching order is in Fishbowl and agrees with Amazon, and get the numbers by product. Owner and admin only.

## What's on the page
- **Amazon Payments** back link, and three buttons: **Upload file again**, **Original file** and **Delete**.
- A summary: the period, the **Deposit** and its date, **Sales**, **Units**, and either a green "Columns tie to Amazon's deposit" or a red warning that the columns don't add up to what Amazon reported (check the file is complete). Underneath: the settlement number, how many lines, the file name and who uploaded it.
- **Journal entry** — the one row of columns (Sales, Shipping, Amazon Fees and so on) with the **Total**.
- **Fishbowl** — one of three boxes:
  - Amber **Not in Fishbowl yet.** with a **Create Fishbowl estimate** button.
  - Green: the Fishbowl sales order number, and that its total and every SKU's quantity and amount match.
  - Red: the order doesn't match. A short explanation and a table (**SKU**, **Fishbowl**, **Amazon**, **Why**) show where, with an **Investigate with Sage** button.
- **Amazon Data by SKU** — one row per product: SKU, Description, Qty and the entry's columns, with **Total by SKU** and a "No SKU" line for amounts that belong to no product (advertising, FBA fees). A red "FB" tag beside a quantity is the number keyed on the Fishbowl order when it differs. **Download CSV** saves this table.
- **By line type** (click to open) — every kind of settlement line that feeds each column.

## How to…
### Create the Fishbowl estimate
1. In the **Fishbowl** box click **Create Fishbowl estimate**.
2. Read the confirmation (customer AMAZON - CUSTOMER, the Customer PO made from the settlement dates, Amazon Warehouse, and the sales total) and click OK.
3. **This creates a real estimate in Fishbowl** — never a sales order. Someone then reviews and converts it in Fishbowl. It can take up to a minute.
4. The box turns green with the new number. The check against the file appears after the next Fishbowl sync (three times a day).

The button is greyed out when the original file wasn't kept — use **Upload file again** first.

### Find out why Fishbowl doesn't match
1. Read the **Why** column in the red table.
2. Click **Investigate with Sage** — Sage opens with the question already asked and explains what most likely happened and what to change in Fishbowl.

### Fill in missing quantities or the original file
1. If an amber bar says quantities are blank or the original file wasn't kept, click **Upload file again**.
2. Pick the same settlement's Flat File V2. The numbers stay the same; Qty and the file are filled in.
3. A file for a different settlement is refused — upload that one on the Amazon Payments list instead.

### Download the file Amazon gave us
Click **Original file**.

### Delete the entry
1. Click **Delete** and confirm.
2. The journal entry **and its original file** are deleted. To bring it back, upload the settlement report again on Amazon Payments.

## Good to know
- Deleting here does not change anything in Fishbowl or QuickBooks.
- Clicking **Create Fishbowl estimate** twice doesn't make two: if one already exists it says "Already in Fishbowl as SO …".`,
  },

  /* ─────────────────────────── Faire Payouts ─────────────────────────── */
  {
    path: "/accounting/faire-payouts",
    title: "Faire Payouts",
    section: "Accounting",
    summary:
      "Every customer payment Faire has paid, one row per order: select payments, create a numbered deposit sheet (.xlsx), and tick them off once they're entered in QuickBooks.",
    body: `## What it's for
Faire pays us for wholesale orders after taking its commission and fees, and it pays each order on its own. This page lists every one of those customer payments — one row per paid order — so each can be booked against its customer. Owner and admin only.

Nothing on this page sends anything to QuickBooks. You enter the payment in QuickBooks yourself, then tick it here so everyone can see it's done.

## What's on the page
- **Not in QBO (N)** / **All (N)** — switch between payments still to enter and every payment.
- **Search customer or order** — type part of a customer's name, an order number or a date (2026-11-10).
- "Synced from Faire …" — when the numbers were last pulled. They refresh every hour on their own.
- **Deposits** — opens the list of deposits already made.
- **Refresh from Faire** — pulls the latest paid orders now.
- **Table columns**: **Paid** (the day Faire paid it), **Customer** (with the Faire order number underneath), **Units**, **Sales**, **Shipping Reimb.**, **Received** (Sales + Shipping Reimb.), **Faire Costs** (everything Faire took out), **Net Payment** (what Faire paid for that order) and **QuickBooks**.
- The **QuickBooks** column shows the deposit number (for example FAIRE-DEP-0001 — click to open it) when the payment is in one, and either a **Mark entered** button or a green **Entered in QBO**.
- 25 payments per page, with arrows under the table.
- Click a row to open that payment.

## How to…
### Create a deposit
1. Tick the box beside each payment the deposit should cover — normally every payment that landed in the bank together (the box in the heading ticks the whole page). A dark bar shows how many are selected and their net total.
2. Click **Create deposit (.xlsx)**.
3. One deposit covering those payments is saved with the next number, its spreadsheet downloads, and its page opens. It lists the payment to receive from each customer and the deposit lines.
4. Enter it in QuickBooks, then click **Mark entered in QBO**.

The button is greyed out if any ticked payment is already in a deposit — untick it, or delete that deposit first.

### Mark payments entered in QuickBooks
- One payment: click **Mark entered** on its row.
- Several: tick them and click **Mark entered in QBO** in the dark bar.
- It records your name and the date, and the payment drops off the **Not in QBO** view.

### Undo a tick
Click the green **Entered in QBO** on the row (hover it to see who ticked it and when), or tick the payments and click **Mark not entered**.

### Check payments against the bank
Faire can send several payments as one deposit. Search for the date (for example 2026-11-10), tick the whole page, and compare the net total in the dark bar with the deposit.

## Good to know
- The first sync brings in about 13 months of payments.
- This page used to show one row per day. Days that were marked entered carried over to each payment from that day.
- "No payments yet — click Refresh from Faire" appears before the first sync; "Every payment is entered in QBO" means the **Not in QBO** view is empty.
- **Clear** in the dark bar unticks everything.`,
  },
  {
    path: "/accounting/faire-payouts/journal-entries",
    title: "Faire Deposits",
    section: "Accounting",
    summary:
      "Every deposit sheet made from Faire customer payments, newest first, with its number, deposit total and whether it's been entered in QuickBooks.",
    body: `## What it's for
The record of what was booked for Faire. Each row is one deposit made on Faire Payouts. Reach it with the **Deposits** button on Faire Payouts. Owner and admin only.

## What's on the page
- **Faire Payouts** back link.
- **Table columns**: **Deposit** (the number, e.g. FAIRE-DEP-0001), **Date** (the latest day a payment in it was paid), **Memo** (the dates and how many customer payments it covers), **Deposit Total**, **Created** (who and when) and **QuickBooks** — green **Entered in QBO** or amber **Not entered**.
- Click a row to open the deposit.

## How to…
### Find what still needs entering in QuickBooks
Look down the **QuickBooks** column for **Not entered**, and click the row to open it.

### Make a new deposit
Deposits aren't made here. Go back to **Faire Payouts**, tick the payments and click **Create deposit (.xlsx)**.

## Good to know
- This list can't be searched, sorted or edited. Ticking, downloading and deleting happen on the deposit's own page.`,
  },
  {
    path: "/accounting/faire-payouts/journal-entries/[id]",
    title: "Faire deposit",
    section: "Accounting",
    summary:
      "One Faire deposit: the payment to receive from each customer, the deposit lines that bring it to what Faire sent, the .xlsx download, the Entered in QBO tick and Delete.",
    body: `## What it's for
The worksheet for entering Faire money in QuickBooks. Fishbowl already invoices each Faire order to its customer but never records the payment, so it is done here in two QuickBooks steps: receive each customer's payment, then make one deposit. Opened from Faire Deposits, from the deposit number on Faire Payouts, or automatically right after you create one. Owner and admin only.

## What's on the page
- **Faire Deposits** back link, and three buttons: **Download .xlsx**, **Mark entered in QBO** (or green **Entered in QBO**) and **Delete**.
- A summary: the deposit number, its **Date**, the **Deposit** amount (what Faire sent), the memo, who created it and when, and whether it's entered in QBO.
- **Step 1 — Receive payments** — one row per customer: **Customer** (as Fishbowl names them), **Invoice (Fishbowl SO)**, **Faire order**, **Paid** and **Payment** (the invoice total). The bottom row is the total now sitting in Undeposited Funds.
- **Step 2 — Make the deposit** — **From account**, **Memo** and **Amount**: the payments from Undeposited Funds, then a line for each Faire cost (commission, processing fees, discounts, shipping subsidy — these are negative) and one for the freight difference. The yellow **Deposit total** says "matches what Faire sent".
- **Detail** table — every customer payment: **Paid**, **Order** (click the number to open that payment), **Customer**, **Fishbowl SO**, **Invoice**, **Sales**, **Shipping Reimbursed**, **Total Received**, **Brand Discounts**, **Faire Commission**, **Processing Fees**, **Shipping Subsidy**, **Other** and **Net**, with a **Total** row.

## How to…
### Enter it in QuickBooks
1. For each row in step 1, receive a payment from that customer for the **Payment** amount, apply it to the invoice shown, and deposit it to Undeposited Funds.
2. Make one deposit to the bank account named in step 2: select those payments, then add each line under them with its account and amount (negative amounts as shown).
3. Check the deposit total equals the yellow **Deposit total**, and that it matches the bank.
4. Click **Mark entered in QBO**. The payments it covers are ticked too.

### Undo the tick
Click the green **Entered in QBO**. The deposit and its payments go back to not entered.

### Delete a deposit made by mistake
1. Click **Delete** and confirm.
2. The deposit is removed **for good** and its payments can go into a new one. Ticks already on those payments stay as they are.
3. If it was already entered in QuickBooks, delete it there too — this page doesn't touch QuickBooks.

## Good to know
- **Freight difference**: the invoice carries the freight ops added; Faire reimburses its own shipping amount. The gap between what Faire paid in and the invoices goes on one Freight Revenue line.
- Amber **Not found in Fishbowl** means no Fishbowl order carries that Faire order number yet, so there is no invoice to apply the payment to. Wait for the order to reach Fishbowl, then delete the deposit and create it again.
- When an order shipped in parts, its Fishbowl orders are listed together and the payment is their total.
- An amber account reading "Faire adjustments — choose an account" means Faire paid differently from its itemised costs on some orders. Pick the account for that line yourself.
- The payments are shown as they were when the deposit was made; a later sync doesn't change a saved deposit.
- The account numbers are suggestions from the chart of accounts; confirm them with the CPA.`,
  },
  {
    path: "/accounting/faire-payouts/[order]",
    title: "Faire customer payment",
    section: "Accounting",
    summary:
      "One Faire customer payment: what Faire paid in for the order, the costs it took out, the net payment and what sold by SKU.",
    body: `## What it's for
Shows exactly what makes up Faire's payment for one customer's order, so it can be entered against that customer. Opened by clicking a row on Faire Payouts. Owner and admin only.

## What's on the page
- **Faire Payouts** back link, and two buttons: **Payment** and **Mark entered in QBO** (or green **Entered in QBO**).
- A summary: the customer, the Faire order number, the day it was paid, the **Net payment**, the units, whether it's entered in QBO (and by whom) and the deposit it's in, if any.
- **Payment** — **Sales** and **Shipping Reimbursed** add up to **Total received**; under **Faire costs** are **Brand Discounts**, **Faire Commission**, **Processing Fees**, **Shipping Subsidy** and **Other**, adding up to **Total costs**; the yellow line is the **Net payment**.
- **Products sold** — **SKU**, **Product**, **Qty** and **Sales**. Testers carry a small "tester" tag.

## How to…
### Download the numbers
**Payment** downloads this payment's figures as a CSV file.

### Mark it entered in QuickBooks
Click **Mark entered in QBO**. To undo, click the green **Entered in QBO**.

### Put it in a deposit
That is done from the Faire Payouts list: tick the payment (alone or with others) and click **Create deposit (.xlsx)**.

## Good to know
- Faire pays each order on its own; several payments can reach the bank as one deposit on the same day.
- An amber note appears when **Other** isn't zero — it's what Faire paid differently from its itemised costs (adjustments it doesn't break out).
- If Faire reported damaged or missing items, the amount is shown for information only; it isn't deducted from this payment.
- Ticking here doesn't send anything to QuickBooks.`,
  },

  /* ─────────────────────────── QuickBooks Connection ─────────────────────────── */
  {
    path: "/accounting/quickbooks-connection",
    title: "QuickBooks Connection",
    section: "Accounting",
    summary:
      "Which QuickBooks Desktop accounts Fishbowl posts to (defaults and items with their own accounts), and a real example of each kind of posting — invoice, cost of goods, payment, inventory adjustment, customer/vendor updates.",
    body: `## What it's for
Shows how Fishbowl talks to QuickBooks Desktop, read live from Fishbowl. Owner and admin only. Read-only.

## What's on the page
- **Status**: last nightly export (6 PM) and whether it had errors; whether QuickBooks Online is connected (it isn't — Fishbowl only posts to Desktop).
- **Alerts**: e.g. a single shipment that posted an unusually large cost of goods, or parts that post inventory to a liability account.
- **What each transaction looks like in QuickBooks**: the latest real example of each posting type with its debit/credit lines — a shipment's **invoice** (Accounts Receivable vs Gross Sales / Tester Sales / Freight Revenue), its **cost of goods** entry (COGS vs Inventory Asset), a **payment** (Undeposited Funds vs Accounts Receivable), an **inventory adjustment** (Inventory Adj/Cycle Count vs Inventory Asset), and customer/vendor updates (no money).
- **Default accounts**: the account Fishbowl uses for each purpose unless an item says otherwise.
- **Items with their own accounts**: testers, displays and fills that post somewhere other than the default.
- **Discount & adjustment reasons**: which expense and income accounts each discount reason posts to.
- **What's been posted in 2026**: counts per month and type.

## Good to know
- Purchase orders, receipts and vendor bills are not sent by Fishbowl — they're entered in QuickBooks by hand.
- Every payment goes to Undeposited Funds; no payment method has its own deposit account.`,
  },

  /* ─────────────────────────── QBO Transition ─────────────────────────── */
  {
    path: "/accounting/qbo-transition",
    title: "QBO Transition",
    section: "Accounting",
    summary:
      "The plan for moving from QuickBooks Desktop to QuickBooks Online by January 1, 2027: an editable week-by-week checklist with owners, dates and our recommendations, plus pricing, migration approach, risks and contacts.",
    body: `## What it's for
The plan (prepared Oct 30, 2026) for moving FMG's books from QuickBooks Desktop to QuickBooks Online so all 2027 activity is in QBO from January 1. Any internal user can edit the checklist.

## What's on the page
- **Key dates**: decisions and purchase Nov 6, test migration Nov 16, go/no-go Nov 25, go-live slot confirmed Dec 18, last Fishbowl → QBD export Dec 31 at 6 PM, QBO is the book of record Jan 1, go-live migration and Fishbowl → QBO Jan 4–6, 2026 closed and QBD archived Jan 29.
- **Checklist**: every task (decisions, clean-up incl. the $3.8M COGS posting on SO 23786, Fishbowl switch-over, QBO setup, migration, training, year-end, milestones) with type, systems, owner, start/due dates, status and — where we have one — our recommendation, highlighted in teal. Click a task to edit it in a pop-up; tick the box to mark it done. Group by week (with a week-by-week strip showing progress, late tasks and milestones), by type or by owner; filter by owner, type, status or recommendations; download as CSV.
- **Plans & pricing** (recommended: QBO Plus, 1 year, $1,355; conversion $1,000), **Migration approach** (A full conversion — recommended; B fresh start — fallback; C do-it-yourself), **Risks**, **Contacts** (who at Fishbowl handles what).

## Good to know
- Dates are a proposal; confirm them with Fishbowl and the CPA.
- Once Fishbowl posts to QBO, don't also book the Inventory Journal entry for the same months.`,
  },

  /* ─────────────────────────── Chart of Accounts ─────────────────────────── */
  {
    path: "/accounting/chart-of-accounts",
    title: "Chart of Accounts",
    section: "Accounting",
    summary:
      "The current QuickBooks Desktop chart of accounts and the proposed clean chart for QuickBooks Online, side by side, with every change mapped and downloads of both.",
    body: `## What it's for
Cleaning up the chart of accounts before the move to QuickBooks Online. Everyone internal can view and download; owners and admins (Julie and Blake) can import and edit.

## How business units are tracked
One chart for the whole company. Business unit (FMG core/shared, Natural Inspirations, Sassy and Co) is a QBO class on each transaction, so a P&L by class shows each one's profit. Only Sales and COGS get per-brand sub-accounts (40010/40020/40030 and 50010/50020/50030), because Fishbowl posts those itself from the product's income account and the part's COGS account.

## How to use it
1. In QuickBooks Desktop: Reports → List → Account Listing → Excel → Create New Worksheet. Click **Import current chart** and pick the file.
2. The first import drafts a proposed chart: every current account kept, renamed, merged (duplicates like the uncategorized and "Ask Julie" accounts) or retired (Fishbowl mapping-issue suspense accounts), plus the six brand Sales/COGS accounts.
3. Edit the **Proposed** tab in place: number, name, parent, QBO type, business unit, change and notes save when you leave the cell. **Add account** adds a new one. **Start over from current** throws the edits away and redrafts.
4. **Changes** shows where every current account lands.
5. Downloads: Current, Proposed, a **QBO import file** (QBO → Settings → Import data → Chart of accounts; leaves out merged/retired accounts) and **Everything (.xlsx)** with all four sheets.

## Good to know
- Re-importing replaces the current chart but keeps the proposed edits.
- Accounts marked "Fishbowl default" are the ones Fishbowl posts to; when they change, re-map them in Fishbowl's accounting wizard.
- Needs migration 20261030000000; until it's applied an import is a preview only (download works, nothing saves).`,
  },

  /* ─────────────────────────── Inventory Journal ─────────────────────────── */
  {
    path: "/accounting/inventory-journal",
    title: "Inventory Journal",
    section: "Accounting",
    summary:
      "The monthly Inventory journal entry for QuickBooks Online since Jan 1 2026: beginning inventory + purchases + value added in production − ending inventory moves to Cost of Goods Sold, with the item detail behind each month.",
    body: `## What it's for
Inventory bills are entered in QuickBooks Online to **Inventory Asset**, so once a month the value that left inventory — sold, used in production, scrapped or adjusted — has to move to **Cost of Goods Sold**. This page works that out from Fishbowl for every month since January 1, 2026. Owner and admin only. Read-only.

## What's on the page
- Four totals: inventory on Jan 1, purchases since, inventory now, and total to COGS since Jan 1.
- One row per month: **Beginning**, **+ Purchases**, **+ Added in production**, **− Ending**, **= To COGS**, and the entry (Dr Cost of Goods Sold / Cr Inventory Asset). The current month says "So far — not final until the month ends".
- Click a month for the **journal entry** (date = last day of the month, memo, the two lines), **Copy entry**, **QBO import file**, and **How it adds up** (the values and units: made, used in production, shipped, adjusted, returns).
- **Show item detail** (about 40 seconds) lists every item with its beginning, purchases, ending and to-COGS value, biggest first, and **Download item detail** saves it. The items add up to the month's entry.
- **All months for QBO import** downloads every finished month in QuickBooks Online's journal-entry import layout (Settings → Import data → Journal entries).

## Good to know
- Values are Fishbowl's average cost from its nightly snapshot of every item (all locations). Purchases are PO receipts at the PO price.
- **Added in production** is value that comes in through Fishbowl work orders rather than as stock: finished goods made minus the parts they used. It's mostly Kapra's fill and filling, which is billed to Inventory Asset but never received into Fishbowl as a part. Without it, busy production months would understate COGS.
- A month can come out negative (shown in amber) when inventory grew by more than came in — usually an upward count adjustment. The entry then runs the other way: Dr Inventory Asset / Cr COGS.
- If a vendor bill differs from its PO (freight, a price change), that difference stays in Inventory Asset until someone adjusts it.
- Don't book this if Fishbowl is also sending shipment COGS to QuickBooks Online — COGS would be counted twice.
- **Ask Sage**: "What's the inventory entry for October?", "Why was September negative?", "Which items drove March?" — it reads the same numbers and can pull a month's item detail.
- The item-by-item SQL behind it is also on the [Fishbowl sandbox](/fishbowl-sandbox) (**Acct: inventory valuation (YTD)**), where you can run it and download the result.`,
  },

  /* ─────────────────────────── Stripe Payouts ─────────────────────────── */
  {
    path: "/accounting/stripe-payouts",
    title: "Stripe Payouts",
    section: "Accounting",
    summary:
      "Every Stripe deposit to the bank, broken into the orders it paid, refunds and Stripe fees — for the deposit's journal entry in QuickBooks.",
    body: `## What it's for
Stripe pays card sales (Sassy checkout and wholesale card-on-file charges) into the bank in batches. Fishbowl has already put each order into QuickBooks as an invoice, so each deposit's journal entry clears those invoices. This page shows which orders each deposit paid. Owner and admin only.

## Using it
- One row per deposit, newest first, read live from Stripe: **Payments**, **Refunds**, **Stripe Fees**, **Other**, **Net Deposit** (what hit the bank) and how many orders it paid.
- Click a row for the lines: each payment's order #, customer, **Fishbowl #** and Fishbowl customer, with amount, fee and net. **Copy lines** copies them for Excel.
- A warning marks payments that couldn't be matched to an order, and any deposit whose lines don't add up.
- **Show example** swaps in made-up payouts to show how it works; it's clearly labelled. **Refresh** re-reads Stripe. Arrows page through older deposits (10 at a time).`,
  },

  /* ─────────────────────────── System Handbook ─────────────────────────── */
  {
    path: "/handbook",
    title: "System Handbook",
    section: "System",
    summary:
      "A plain-English overview of the systems behind the portal, what runs automatically, where the full documentation lives, and who to contact.",
    body: `## What it's for
A read-only orientation page for the owner: how the portal works and where everything is documented, so someone new could pick it up. Owner and admin only.

## What's on the page
- **Who runs what** — Hosting (Vercel), Database & login (Supabase), Business data (Fishbowl), Fulfillment (Point B Solutions), the code (GitHub repository), and Full documentation (/docs in the repo).
- **The systems, in plain English** — Fishbowl, Point B / Synapse, Shopify, Faire, MarketTime, Email (Resend + Outlook), Slack, Carrier tracking.
- **What happens automatically** — inventory & sales refresh, storefront orders into Fishbowl, shipping & delivery emails, marketing email.
- **The full documentation** — chapter checklist (done vs planned) and a link to the **Technical Roadmap**.
- **Key contacts** — primary developer, Point B contact, hosting, Fishbowl vendor.

## Good to know
Nothing on this page can be edited from the app.`,
  },

  /* ─────────────────────────── Order Check ─────────────────────────── */
  {
    path: "/pointb-check",
    title: "Order Check",
    section: "System",
    summary:
      "Check that Fishbowl and the Point B warehouse agree on recent orders — tracking, quantities and the shipping charge.",
    body: `## What it's for
A read-only reconciliation page: confirms our books (Fishbowl) and the warehouse (Point B / Synapse) agree. Owner and admin only.

## What's on the page
- **Reconciliation**: recent orders through Point B, loaded when the page opens. **Run** refreshes it. Switch between **board** (columns **Awaiting shipment**, **Shipped — to finalize**, **Complete**) and **grid** (tables by status with Order, Channel, Fishbowl tracking, Point B tracking, Status). Each order is tagged **Aligned**, **Review** or **Awaiting ship**.
- **Check a single order**: type an order number and search.

## How to…
### Check one order in detail
Click an order (**View →**) or type its number under **Check a single order**. You get checks for **In both systems**, **Tracking matches** and **Shipping charge matches**, side-by-side Fishbowl and Point B details, and **How the shipping charge is built** (Point B total × 1.25 = the Fishbowl shipping line).

## Good to know
If Point B isn't connected in this environment, only Fishbowl orders show.`,
  },

  /* ─────────────────────────── Point B Fields ─────────────────────────── */
  {
    path: "/pointb-relationships",
    title: "Point B Fields",
    section: "System",
    summary:
      "For a real order, see every field Point B returns, its value, the Fishbowl field it maps to, and who pushes it.",
    body: `## What it's for
A technical, read-only view of how Point B order data maps to Fishbowl. Owner and admin only.

## How to…
1. Pick a recent order from the dropdown, or type any order number ("…or type any order #") and click **View**.
2. Read the summary (Fishbowl SO, Warehouse order, Line items, Tracking) and the **Fields** table: Point B field, Value, Fishbowl field (or "unmapped"), and **Push** (Connector → Point B, Point B → Connector, Human (in Fishbowl), or Fixed value). Tick **Show all** to include pass-through fields.
3. **Charges** lists Point B's fees, the total, and the total × 1.25 that becomes the Fishbowl shipping line.

## Good to know
A banner at the top says whether Point B's charge types all match the contract, or flags new charge types and the orders they came from. It checks the 50 newest shipped orders from the last 30 days, and tells you if Point B didn't respond. "Isn't in Point B yet" means the order may not have shipped.`,
  },

  /* ─────────────────────────── Activity Log ─────────────────────────── */
  {
    path: "/activity",
    title: "Activity Log",
    section: "System",
    summary: "What each person added, edited or deleted in FMG over the last 30 days, with the old and new value of every field that changed.",
    body: `## What it's for
A record of who changed what. Whenever a signed-in team member or rep adds, edits or deletes something in FMG (a product's price, a task, a discount, a site page, an order's status and so on), the database writes a line here on its own. Owners and admins can open it; it is under **System** in the sidebar.

It only shows changes. It cannot put anything back: to reverse a change, open the record and set the old value, which the log shows you.

## The list
Newest first. Each line has **When**, **Who**, **What** (for example "Edited product Hand Crème", with the part of FMG it belongs to) and **Change**, which names the first field that moved with its old and new value and counts the rest.
- Click a line to open it. An edit lists every field that changed with **Before** and **After**. Something added lists the values it was given; something deleted lists what it held.
- Under an open line, **Everything that happened to this …** narrows the list to that one record. **Show everything** at the top goes back.
- Changes made in one go are one line. When the same person adds, edits or deletes three or more things seconds apart (a batch of unique discount codes, an automation with its steps and emails, a bulk edit), the line says for example "Added 40 discount codes", names the first few and says how long it took. Click it to list each change, then click one to see its fields.
- The list shows 50 lines to a page. **Previous** and **Next** at the bottom move between pages, and the count beside them says how many lines and how many changes match.

## Filters
- **Search** looks through the lines already shown: names, people, field names.
- **Everyone** picks one person. Each name is listed once, even when that person has more than one login.
- A filter that is set is tinted, and **Clear** beside the filters puts them all back.
- **All of FMG** picks one part: Products, Inventory, Orders, Customers, Discounts, Website, Email, Marketing, Team and tasks, Accounting, Settings, or Everything else.
- The last menu picks the period: 24 hours, 7 days or 30 days.

## What is and isn't recorded
- Recorded: changes saved by a signed-in team member or rep, whichever page they were on.
- Not recorded: automatic syncs and uploads of sales and inventory data, scheduled jobs, emails sent, what shoppers do on the stores, sign-in details, and the text of support and Sage chats.
- Pushes to MarketTime and Faire have their own log, with undo, on the product's Marketplaces tab.
- Anything that looks like a password or key is shown as "[hidden]".
- Lines are kept for 30 days, then removed.
- A save that changes nothing leaves no line.

## How to
- **See what someone did today:** pick the person, then **Last 24 hours**.
- **Find who changed a product's price:** pick **Products**, search the product's name, and open the lines that mention the price.
- **See one record's whole history:** open any line for it and click **Everything that happened to this …**.`,
  },

  /* ─────────────────────────── Fishbowl sandbox ─────────────────────────── */
  {
    path: "/fishbowl-sandbox",
    title: "Fishbowl sandbox",
    section: "System",
    summary:
      "See and run Fishbowl SQL: read-only queries against the live Fishbowl database, with saved examples, results on screen and a CSV download.",
    body: `## What it's for
The page for Fishbowl SQL. It shows the SQL behind the portal's Fishbowl reports, runs any read-only query against the live Fishbowl database, and downloads the result. Owner and admin only. It is not in the menu: open it at [Fishbowl sandbox](/fishbowl-sandbox).

This is the answer when someone asks for "the Fishbowl SQL page", "where can I see the FB SQL", "run a Fishbowl query" or "a Fishbowl report from SQL".

## What's on the page
- **Live inventory**: **Load inventory** lists every part with its quantity, straight from Fishbowl.
- **Data query (SQL)**: a box holding the SQL, a row of saved queries above it, and **Run query**.
- Saved queries: **Acct: inventory valuation (YTD)** (the item-by-item figures behind the Inventory Journal; takes about 40 seconds), **Sales orders**, **Line items**, **Open sales orders**, **Parts (50)**, **All SKUs (parts + UPC)**, the shipping **Probe** queries and **Shipments + tracking**, and the accounting ones: **Acct: export health**, **Acct: unposted queue**, **Acct: stuck records**, **Acct: recurring errors**, **Acct: QB chart of accounts** and **Acct: QB classes**.
- Results show in a table (the first 1,000 rows on screen). **Download CSV** saves every row for Excel.

## How to…
1. **See the SQL behind a report:** click its saved query. The SQL appears in the box, where you can read or copy it.
2. **Run it:** click **Run query**.
3. **Get it as a file:** click **Download CSV** above the results.
4. **Run your own:** type or paste SQL into the box (for example a saved query copied out of Fishbowl, or \`SELECT * FROM your_view\`), then **Run query**.

## Good to know
- Read-only. Only queries that start with SELECT or WITH run, so nothing in Fishbowl can be changed from here.
- Edits to the SQL in the box aren't saved. Clicking a saved query puts its original SQL back.
- To change the dates on the inventory valuation, edit them in the SQL (each date appears a few times).
- Sage can't run Fishbowl SQL itself; it points here.

## Where "Channel" comes from
The portal's **Channel** (WEB, GIFT, SALON/SPA, PHARMACY and so on, on sales orders, Sales Hub and the wholesale customer list) is Fishbowl's **QuickBooks Class**. Fishbowl has no field called Channel; the portal renames the class.
- The SQL, in the **Sales orders** saved query: \`QBCLASS.name AS Channel\`, joined with \`LEFT JOIN QBCLASS ON customer.qbClassId = QBCLASS.id\`.
- It is the class set on the **customer**, not on the order. Every order for a customer shows the same Channel, and changing the customer's class in Fishbowl changes it on all their orders at the next sync.
- To check: click **Sales orders** to read those lines, or click **Acct: QB classes** then **Run query** to list every class name; they match the Channel values in the portal.
- A different thing: "channel" on a storefront order or a product (d2c / wholesale) is the portal's own retail-or-wholesale flag, not this.`,
  },

  /* ─────────────────────────── Sage Rules ─────────────────────────── */
  {
    path: "/sage-rules",
    title: "Sage Rules",
    section: "System",
    summary: "Every action Sage can take, and the rules she is given for it.",
    body: `## What it's for
Sage can take about 46 actions, such as looking up data, drafting an email or creating a discount code. For each one she is given wording that says when to use it and what rules apply, for example "call this ONLY after the user says yes". This page shows that wording. Owner and admin only. Admins can read; only the owner can reword an action.

## The page
- A search box and a menu: **Every action** or **Reworded**.
- The table: **Action** (a plain name, with Sage's internal name under it), **Used on** (the page it belongs to, or Every page), **Rules** (the start of the wording), **Size** (characters sent to Sage with every question) and **Wording** (the version number, then **Original**, or **Reworded** with who and when).
- Click an action to open it and read the full wording.

## Reword an action (owner)
1. Click the action to open it.
2. Edit the text in the box.
3. Click **Save wording**. Sage uses the new wording within a minute.

To undo, open the action and click **Put the original back**.

## Versions
Every save is kept as a numbered version. v1.0 is the built-in wording, v1.1 the first change, v1.2 the next. The first number goes up (v2.0) when the built-in wording itself is updated in the portal.
1. Open an action. **Version history** lists every version, newest first, with who saved it and when. The one Sage is using is marked **In use**.
2. Click **View** to read a version.
3. Click **Bring back** to use it again (owner only). That is saved as a new version, so no version is ever lost.

## Good to know
- Rewording changes what Sage is told, not what an action can do. Confirm buttons, drafts that stay drafts, and automations that start switched off are built into the portal.
- Two actions can't be reworded here because the app builds most of their text: **Look up data** (the list of data Sage can read) and **Build a report** (the report rules).
- Shorter wording costs a little less, because the whole list is sent with every question.
- Sage's general manners (one question per reply, never sending email) are not on this page; they are part of her main instructions.`,
  },

  /* ─────────────────────────── Sage Usage ─────────────────────────── */
  {
    path: "/sage-usage",
    title: "Sage Usage",
    section: "System",
    summary: "Every question the team asked Sage, and where Sage fell short.",
    body: `## What it's for
A log of what people ask Sage: who asked, which page they were on, what Sage did, and how it ended. Use it to see who relies on Sage and what Sage still can't do. Owner and admin only. Click a question to open the whole chat it was part of, with Sage's answers. Answers are kept from December 4, 2026; earlier questions show without one.

## The page
- A search box, then three menus: **Everyone** (pick one person), **Every question** (pick which questions to show) and the period (**Last 7 days**, **Last 30 days**, **Last 90 days**, **Last 12 months**).
- A switch: **By chat** (one row for each chat) or **By question** (one row for each question). Your choice is remembered on that computer.
- **By chat** rows show when the chat started, who, the page, the first question with the next two under it, how many questions it had, everything Sage did, the worst way any question ended, how many still need a look, the chat's total cost and its thumbs. A search or filter keeps a chat when any of its questions matches. Click a row to open the chat at the first question that needs a look.
- A one-sentence summary: how many questions, in how many chats, from how many people, how many Sage couldn't help with, and who asked the most.
- The table, newest first: **When**, **Who**, **Page**, **Question**, **What Sage did**, **How it ended** and **Rating**. Rows worth reading are tinted.
- **Download** saves what's showing as a spreadsheet file.
- **Workbooks:** when Sage made someone a spreadsheet, the file shows as a button under **What Sage did** and in the open chat. Click it to download the same workbook. It is built again when you click, so a sheet that looks data up shows today's numbers. Workbooks made before this was switched on can't be shown.

## How it ended
- **Answered**: Sage gave an answer.
- **Couldn't help**: Sage said it couldn't do it or wasn't sure. This is judged from Sage's wording, so it is a pointer, not an exact count.
- **Broke**: Sage hit an error.

## How to…
1. **Find what Sage is missing:** choose **Needs a look** in the second menu. It shows questions Sage couldn't help with, ones that broke, and ones the person marked not helpful, until someone marks them resolved.
2. **See one person's questions:** pick their name in the first menu.
3. **Clear one you've dealt with:** click **Mark resolved** under **How it ended** on the row, or at the top of the open chat. It leaves **Needs a look** and the dashboard's **Where Sage fell short** card (there, click the check beside the question). Choose **Resolved** in the second menu to see them again, and **Resolved · put back** to undo.
4. **See the workbooks Sage made:** choose **Made a workbook** in the second menu, then click a file to download it.
5. **See the thumbs:** people rate an answer with the thumbs under it in Sage. Choose **Marked not helpful** or **Marked helpful**.

## Good to know
A "Follow-up" note under a question means it was not the first question in that chat. You can also ask Sage about this log, for example "what did the team ask Sage this week?".`,
  },

  /* ─────────────────────────── Self Improvement ─────────────────────────── */
  {
    path: "/self-improvement",
    title: "Self Improvement",
    section: "System",
    summary:
      "A daily review of the portal that lists what could be better, for an owner or admin to approve, dismiss or turn into a task.",
    body: `## What it's for
Every morning the portal reviews itself and writes down a few ideas for making it better. You decide what happens to each one. Nothing is changed until you approve it. Owner and admin only.

## Where the ideas come from
- **Daily review:** it reads how the portal was used over the last two weeks: questions where Sage could not help or was marked not helpful, bug reports that are still open, and the pages people ask Sage about most.
- **Code review:** Claude Code reads the code and the pages themselves and files what it finds here.

## What's on the page
- A search box, a switch for **Open / To review / Approved / Done / Dismissed / All**, and **Review now**.
- A line saying when it last reviewed and what it read.
- The list: the idea, the page it is about, what kind of change it is, roughly how much work, its status and when it was found.

## How to…
### Decide on an idea
1. Click an idea to open it. You see what was seen, the change proposed, and the brief written for Claude Code.
2. Click **Approve** to queue it to be built, or **Dismiss** if you don't want it. A dismissed idea is not suggested again.

### Get an approved idea built
An approved idea is picked up by Claude Code, which builds it and reports back here with a link to the change; the idea then shows **Done**. To build one right away, open it, click **Copy** next to the brief and paste it into Claude Code.

### Track it as a task instead
Open the idea and click **Add to Task List**. It becomes a Medium task owned by you; the button then opens that task.

### Run a review now
Click **Review now**. It takes up to a minute and tells you how many new ideas it added.

## Good to know
- The daily review only sees how the portal is used, not the screens themselves. A quiet week means few or no new ideas.
- The same idea is never listed twice.`,
  },

  /* ─────────────────────────── Technical Roadmap ─────────────────────────── */
  {
    path: "/technical-roadmap",
    title: "Technical Roadmap",
    section: "System",
    summary:
      "Where the Point B / Synapse warehouse integration stands and what's being built next.",
    body: `## What it's for
A read-only reference for in-flight integration work, currently the Point B / Synapse 3PL connection. Owner and admin only.

## What's on the page
- **Roadmap** — numbered steps with a status (In progress, Planned, Investigate): replace the LilyPad connector, sync Fishbowl inventory with Point B, evaluate the Shopify integration.
- **Point B / Synapse at a glance** — account and connector facts.
- **Polling & manifest schedule** (Central time).
- **Order → ship lifecycle** — each step marked as automatic or done by a person (e.g. clicking **Ship** in Fishbowl).

## Good to know
Nothing here can be edited in the app.`,
  },

  /* ─────────────────────── Product Creation Roadmap ─────────────────────── */
  {
    path: "/product-creation-roadmap",
    title: "Product Creation Roadmap",
    section: "System",
    summary:
      "The six-phase plan for setting up new products from the portal (Fishbowl Part and Product, plus the GS1 UPC), and where it stands.",
    body: `## What it's for
A read-only reference for the project that will let the team create new products from the portal instead of keying them into Fishbowl and GS1 by hand. Owner and admin only.

## What's on the page
- **Roadmap** — the six phases with a status (In progress, Planned, Investigate) and what each is waiting on.
- **How it will work when it's done** — fill in an Excel template, attach it to Sage, then Fishbowl → GS1 → Fishbowl.
- **The rules in short** — the part number pattern (type, kind, fragrance) and which kinds get a Product and a UPC.
- **Decisions needed from Blake and Julie** — the open questions that finish Phase 1.
- **Found while reading Fishbowl** — the UPC count to check in GS1, and UPC and SKU mistakes on live products.

## Good to know
Nothing here can be edited in the app, and products cannot be created from the portal yet.`,
  },

  /* ─────────────────────────── Integrations ─────────────────────────── */
  {
    path: "/integrations",
    title: "Integrations",
    section: "System",
    summary:
      "See when Fishbowl last fed data into the portal, run a sync on demand, check the Slack assistant, and upload data by hand as a fallback.",
    body: `## What it's for
Shows the systems that feed data into the portal and when they last did. Owner and admin only. It isn't in the sidebar — open it from the profile menu at the top right (**Integrations**).

## What's on the page
- **Upload data** (desktop only): **Inventory snapshot** (manual fallback for Point B availability) or **Sales orders + items** (manual fallback if Fishbowl is down).
- **Fishbowl** card: Connected / Not connected, and for each feed (Sales orders, Inventory) the last pull, status, what was pulled, when the next one runs, and **Sync now**.
- **Slack** card: whether the Slack connection and the AI assistant are ready, questions answered, and setup steps if not.

## How to…
### Refresh Fishbowl data now
Click **Sync now** on the feed. A message says what was synced ("Synced N orders…") or why it was skipped.

### Upload a spreadsheet instead
Click **Upload data**, choose the type, and follow the upload window.`,
  },
];
