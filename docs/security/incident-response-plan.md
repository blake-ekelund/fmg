# Security Incident Response Plan

> Historical working draft from December 6. See the [portal rollout guide](portal-rollout.md) and Settings → Security plan for the current controls and approval status. Verify every claim again before submission.

**Fragrance Marketing Group (FMG)**

| | |
|---|---|
| Status | DRAFT. Not in force until the open items at the end are filled in and the owner approves it. |
| Plan owner | Blake Ekelund (owner) |
| Version | 0.1, 2026-12-06 |
| Last reviewed | Not yet reviewed |
| Next review due | Six months after approval, and after any major system change |

This plan says what FMG does when information it holds may have been seen,
taken, changed or lost by someone who shouldn't have it. It covers every system
FMG runs, and it is written to meet section 1.6 of Amazon's Data Protection
Policy for Selling Partner API (SP-API) developers.

## 1. What this covers

**Systems:** the FMG Portal (a Next.js app on Vercel, with its database, file
storage and logins on Supabase), the Sassy and Natural Inspirations storefronts,
the company's Fishbowl, QuickBooks, Stripe, Faire, MarketTime, Point B, Resend,
Microsoft 365 and other external accounts, the source code on GitHub, and the laptops and
phones staff use to reach any of them.

**Information:** everything FMG holds about customers, orders, products, staff
and finances. "Amazon Information" means anything obtained from Amazon: through
the SP-API, from Seller Central, or in Amazon's settlement and order reports. In
the portal today that is the settlement reports and journal entries under
Accounting → Amazon Payments.

**A security incident** is any actual or *suspected* unauthorized access,
collection, use, disclosure, change, corruption or loss of information, or a
breach of any system that holds it. Suspected counts. If in doubt, report it.

## 2. Who does what

| Role | Who | Responsible for |
|---|---|---|
| Incident Lead | Blake Ekelund | Runs the response, makes the decisions, declares an incident open and closed. |
| Incident Management Point of Contact for Amazon (IMPOC) | Blake Ekelund | Sends the report to Amazon and is the one person Amazon talks to. |
| Backup Incident Lead and IMPOC | *To be named* | Does both jobs when the Incident Lead can't be reached within 2 hours. |
| Technical responder | The portal's developer on call (today: Blake Ekelund) | Contains the problem, preserves evidence, finds the cause, fixes it. |
| Communications | Incident Lead | Decides what customers, partners and staff are told, and when. |
| Everyone at FMG | All staff and contractors | Report anything suspicious at once. Don't investigate alone, and don't delete anything. |

One person holding several roles is expected at FMG's size. The backup must be
named before this plan is approved, so there is never a single point of failure.

## 3. Reporting an incident inside FMG

Anyone who sees or suspects an incident tells the Incident Lead **straight
away**, by phone first and then in writing:

- Phone or text: *number to be added*
- Email: *address to be added*
- If there is no answer within 2 hours, the backup.

Say what you saw, when, on which system, and what you have already done. The
time the Incident Lead is told (or the time a monitoring alert fired, if
earlier) is the **time of detection**. Every deadline below runs from it.

## 4. Reporting to Amazon: within 24 hours

If the incident involves, **or might involve**, Amazon Information, the IMPOC
emails **security@amazon.com within 24 hours of the time of detection**. Don't
wait until the investigation is finished: send what is known and follow up.

The email states:

1. FMG's name, its Amazon seller ID and SP-API developer ID, and the IMPOC's name, email and phone.
2. When the incident was detected and when it is believed to have started.
3. What happened, as far as is known, and which systems are affected.
4. What Amazon Information is or may be involved, and roughly how much.
5. What has been done to contain it.
6. What happens next, and when the next update will come.

Rules that always apply:

- FMG **does not speak for Amazon**. Nobody at FMG contacts a regulator, a customer or the press on Amazon's behalf unless Amazon asks for it in writing.
- Reports FMG itself owes to a government body or regulator are FMG's own responsibility and are made in FMG's name only.
- The sent email is saved with the incident record (section 7).

## 5. Kinds of incident and what to do first

The first hour is about stopping the damage without destroying the evidence.

| Kind of incident | Examples | First steps |
|---|---|---|
| **Stolen or leaked credentials** | A staff password phished; an API key or database key pasted somewhere public or committed to GitHub; an Amazon SP-API or Seller Central credential exposed. | Revoke or rotate the credential at once. Sign that user out everywhere. Check the logs for what the credential did. For an Amazon credential, rotate it in Seller Central and report to Amazon. |
| **Someone inside a system who shouldn't be** | Unknown logins to the portal, Supabase, Vercel, GitHub or Seller Central; an account acting oddly; a former staff member's account still working. | Disable the account. Rotate any keys that account could read. Pull the login and activity logs before they age out. |
| **Information sent or shown to the wrong people** | A report or export emailed to the wrong address; a page showing one customer's data to another; a storage folder left public. | Close the exposure (remove access, take the page down). Work out exactly what was visible, to whom, and for how long. |
| **Lost or stolen device** | A laptop or phone that is signed in to FMG systems. | Sign the user out of everything and change their passwords. Wipe the device remotely if possible. List what was stored on it. |
| **Malware or ransomware** | A staff device or a server behaving maliciously; files encrypted. | Take the device off the network. Don't pay, don't wipe, don't keep using it. Rotate every credential that device held. |
| **Loss or corruption of data** | Records deleted or altered without explanation; a failed change that damaged data. | Stop writes to the affected data. Establish what changed from the activity log and backups. Restore from backup once the cause is understood. |
| **A supplier's breach** | Vercel, Supabase, GitHub, Fishbowl, Stripe or another provider reports a breach that could touch FMG's data. | Read their notice for what was exposed. Rotate every credential FMG holds with them. Treat as an FMG incident until shown otherwise. |

For every kind: if Amazon Information is or may be involved, section 4 applies.

## 6. The response, step by step

1. **Record.** The Incident Lead opens an incident record (section 7) with the time of detection.
2. **Assess.** Decide what kind of incident it is, which systems and what information are involved, and whether Amazon Information may be. When unsure, assume yes.
3. **Contain.** Take the first steps in section 5. Prefer disabling and rotating to deleting.
4. **Preserve evidence.** Before changing anything further, save the relevant logs, screenshots, emails and affected files to the incident folder, and note who collected each item, when, and from where. Access to the folder is limited to the Incident Lead, the backup and the technical responder, so the chain of custody is clear.
5. **Notify.** Amazon within 24 hours where section 4 applies. Then any customers, partners or regulators FMG is required to tell, in FMG's own name.
6. **Fix.** Find the cause and remove it. Put the systems back into normal service and watch them closely for at least a week.
7. **Review.** Within 14 days of closing, write down what happened, why, what was done, and what will change so it can't happen the same way again. Update this plan if the response showed a gap.

## 7. Records

Each incident has one record holding: a description of the incident, the
timeline, what information was involved, the actions taken to remediate it, the
corrective controls put in place to prevent a repeat, copies of every notice
sent (including the email to Amazon), and the evidence with its chain of
custody. Records are kept for the life of FMG's Amazon developer agreement and
at least 12 months after it ends, and are given to Amazon on request.

Where the records are kept: *location to be decided*

## 8. Keeping the plan current

- The Incident Lead **reviews and verifies this plan every six months**, and again after any major change to FMG's systems or infrastructure (a new hosting provider, a new database, a new source of Amazon Information).
- A review means reading the plan against the systems as they are, checking every name and contact still works, and walking through one scenario from section 5.
- Each review is logged below with its date, who did it, and what changed.
- All staff with access to FMG systems read this plan when they join and once a year after that.

| Review date | Reviewed by | Changes |
|---|---|---|
| | | |

## Open items before this plan can be approved

- [ ] Name the backup Incident Lead and IMPOC (section 2).
- [ ] Add the Incident Lead's and backup's phone numbers and the reporting email address (section 3).
- [ ] Add FMG's Amazon seller ID and, once issued, its SP-API developer ID (section 4).
- [ ] Decide where incident records and evidence are kept, with access limited as section 6 step 4 says (section 7).
- [ ] Owner approval, with the date; set the first six-month review date in the header.
- [ ] Have every staff member read it.
