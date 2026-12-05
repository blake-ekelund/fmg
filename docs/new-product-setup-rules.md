# New product setup — rule sheet (Phase 1)

**Status: draft for sign-off by Blake and Julie.** Nothing is built yet.
Taken from the 2,262 parts and 1,099 products in Fishbowl on 2026-12-05 (821 active parts follow the `XXX-XX-XX` pattern).

Items marked **DECIDE** need an answer before Phase 2.

## 1. The part number: `TTT-KK-FF`

| Piece | Meaning | Who picks it |
|---|---|---|
| `TTT` | Product type (what it is and what size) | Picked from the list in section 5 |
| `KK` | Kind (finished good, tester, fill, or which component) | Picked from the list in section 2 |
| `FF` | Fragrance or personality | Picked from the list in section 3 |

The portal builds the number, and refuses it if that number already exists in Fishbowl (active or inactive) or in FMG.
No suffixes: nothing after the last two digits.

## 2. Kind (middle two digits)

| Code | Kind | Fishbowl part type | UOM | Location group | Fishbowl Product | UPC |
|---|---|---|---|---|---|---|
| `00` | Finished good | Inventory | Each | Point B Solutions | Yes | Yes |
| `01` | Tester | Inventory | Each | Point B Solutions | Yes | Yes — **DECIDE** (a) |
| `99` | Fill | Non-Inventory | Each | none | No | No |
| `03` `04` `06` `08` | Label: front/top, back, wrap, bottom | Inventory | Each | **DECIDE** (b) | No | No |
| `05` | Printed tube | Inventory | Each | (b) | No | No |
| `07` | Box / carton | Inventory | Each | (b) | No | No |
| `02` `10` | Hang tag / bag | Inventory | Each | (b) | No | No |
| `96` | Shipper (outer case) | Inventory | **Box** | (b) | No | No |
| `97` | Tester "Try me" label | Inventory | Each | (b) | No | No |
| `98` | Tester label application | Service | Each | none | No | No |

Stock packaging that is not tied to one product lives under the `9xx` types instead, with the middle digits saying what it is: `19`–`29` bottles and jars, `30`/`40` tubes, `45`–`48` pumps, `50`–`57` caps.

Decisions:

- **(a) Testers.** The brief said only finished goods for sale get a UPC and a Product. In Fishbowl today 82 of 100 active testers have a Product and 80 have their own UPC. Suggest: keep doing what is done today (tester gets both).
- **(b) Location group for components.** Finished goods and testers sit in Point B Solutions. Labels, tubes, boxes, bottles and caps do not: they are at Kapra Cosmetics (the filler) or FMG. So "location group Point B Solutions" is a fixed answer for `00` and `01` only. Suggest: components default to Kapra Cosmetics, with FMG as the other choice.
- **(c) Tester fill.** 30 or so active parts end in `T` (`112-99-01T` = fill for the tester). That breaks the pattern. Either keep the `T` as the one allowed suffix, or stop making separate tester-fill parts.
- **(d) Out of scope for the first version:** displays (`5xx`, where the middle digits are just a running number), prepacks and kits, `BULK` and `FREE TESTER` parts, catalogs and signage (`4xx`). These stay manual.

## 3. Fragrance / personality (last two digits)

The same code means different things in different lines, so the user picks the **line first**, then the fragrance.

| Code | Natural Inspirations | Sassy Everyday | Sassy Holiday | Sassy Love |
|---|---|---|---|---|
| `01` | Eucalyptus | Bougie Babe | Ho Ho Glow | |
| `02` | Lavender | Queen | Holly Dazed | |
| `03` | Fragrance Free | — | — | |
| `04` | Grapefruit | Bestie | Naughty + Nice | |
| `05` | Sea Salt | Glow Up | Up to Snow Good | |
| `06` | Coconut | Hot Mess | Fa La La Fabulous | |
| `07` | Agave Pear | Fierce Vibes | Sleigh All Day | |
| `08` | Cypres | | | |
| `09` | Orange Ginger | | | |
| `10` | | | | Hot Mom Club |
| `11` | | | | Always Extra |
| `12` | | | | XOXO Babe |
| `13` | | | | Love You Mean It |
| `14` | | | | Bombshell |
| `15` | | | | Crazy Plant Lady |

Lip flavours have their own codes: Lip Butter SPF 30 `30` CIT, `31` MIN, `32` POM, `33` GFR, `34` KLM, `35` COC; Lip Tint `41` CHA, `43` PLM, `44` RAS, `45` SHM.

`00` = no fragrance (stock packaging, mixed sets). `99` = no fragrance on displays.

A new fragrance takes the next free number in its line. Only an owner or admin may add a code to these lists.

## 4. Fixed answers

**Fishbowl**

- UOM: Each (Box for shippers only).
- Location group: Point B Solutions for finished goods and testers (see (b) for components).
- Product number = SKU = part number, exactly. Product is active and for sale.
- The UPC goes in three places, all the same 12 digits: the end of the part description, the part's UPC field, and the product's UPC field.
- Description pattern:
  - Finished good: `Name Size 6cs FRAGRANCE UPC816141012345`
  - Tester: `Name TESTER Size 1cs FRAGRANCE UPC816141012345`
  - Fill: `FILL Name Size FRAGRANCE`
  - Component: starts with the component word in capitals (`LABEL WRAP`, `BOX`, `TUBE`, `SHIPPER`)

**GS1**

- Industry: CPG. Packaging level: Each. Purchasable by consumer: Yes. Variable measure: No. Shipping only: No.
- Brand: Natural Inspirations or Sassy. SKU: the part number.

**Who may create products:** owners, admins and Julie. Customer care stays view-only. **DECIDE:** today every staff role except customer care can edit the catalog, so this is a tighter rule than Products has now.

## 5. Product types in use (first three digits)

| Range | What |
|---|---|
| `100`–`102` | Hand + Face Wash (12oz, 8oz glass, 12oz new) |
| `110`–`112` | Hand + Body Lotion (12oz, 8oz glass, 12oz new) |
| `120`–`125` | Hand Creme: `120` Mini 2oz, `121` Boxed 3.4oz, `122` Sample Packet, `123` Sassy Mini, `124` Sassy Holiday Mini, `125` Sassy Love Mini |
| `130`–`135` | Body Butter: `130` 12oz, `131` Mini 2oz, `135` Sassy Love Mini |
| `140` `150` `160` `180` | Dry Oil 4oz, Bath + Shower Gel 12.5oz, Face + Body Scrub 6oz, Foot Balm 2oz |
| `190` `191` | Handcrafted Soap, Bar Soap 5oz |
| `200` | Fragrance Mist 4oz |
| `220`–`224` | Lip: `220` Lip Butter SPF 30, `221` Lip Tint, `223` Sassy Lip Butter, `224` Sassy Holiday Lip Butter |
| `240` `241` `243` | Eye Pillow, Neck Cozy, Hand Creme Sample |
| `250` `260` | Candle 8oz, Boxed Reed Diffuser |
| `270` `271` `273` | Shampoo, Conditioner, Beard Oil |
| `300` `310` `312` `320` | NI sets: Foot Therapy Kit, Body Care Trio, Mini HC + Lip Duo, Mini Hand Creme Trio |
| `410` `411` `412` | Sassy sets: Happy Vibes, Holiday Dreamer, Mini HC + Lip Duo |
| `400`–`408` | Catalogs, inserts, signage (manual) |
| `500`–`512` | Displays (manual) |
| `600` `700` `800` | Shipping supplies, promos, prepacks (manual) |
| `900`–`927` | Stock packaging: bottles, jars, tubes, bags, pumps, caps |

A new product type takes the next free number in its family. Only an owner or admin may add one.

## 6. How it will be entered (changes Phase 2)

Blake's direction on 2026-12-05: a spreadsheet, not a form.

1. On Products, **Download new-product template** gives an Excel file. The line, type, kind and fragrance columns are drop-downs filled from the lists above, so the file is always current.
2. The user fills one row per product and attaches the file to Sage.
3. Sage works out each part number, checks every row against these rules and against Fishbowl, and shows a review card: what will be created, and any row it refuses and why. This uses the mass-import card Sage already has (review file, Apply, Undo).
4. Apply saves drafts. From Phase 5 it also runs Fishbowl → GS1 → Fishbowl.

## 7. Found while reading Fishbowl

**UPC numbers may be running low.** Every UPC is under `81614101`, which looks like a GS1 prefix that holds 1,000 numbers. The highest one used is 922, and 487 different ones appear in Fishbowl. Fishbowl cannot say how many GS1 has already handed out. Check the remaining count in GS1 Data Hub before Phase 4.

**Hand-keying mistakes in the 243 active finished goods.** These are what the portal rules prevent:

| Part | Problem |
|---|---|
| `123-00-01` | Product UPC is `816141017421`, which is Hot Mess (`123-00-06`). Description says `816141017384`. |
| `112-00-06` and `112-00-07` | Both products carry UPC `816141018978`. |
| `131-00-05` | Product UPC `816141016165`, description says `816141012570`. |
| `125-00-12`, `410-00-07`, `411-00-06` | Product UPC mistyped (extra, missing or wrong digit). |
| `131-00-04` | Product UPC field holds the description text. |
| `124-00-06` | SKU is `120-00-06`. |
| `102-00-01` | SKU is `102-0001`. |
| Totals | 6 have no active Product, 28 have a Product with no UPC, 133 have a SKU that is blank or differs from the part number. |

## Sign-off

- [ ] Blake
- [ ] Julie
