# Amazon SP-API Developer Profile: draft answers

**Fragrance Marketing Group (FMG)** · Draft of 2026-12-06 · Not yet submitted

Amazon rejected FMG's Developer Profile on five questions. This is a draft
answer to each, for a **new case** (Amazon asked that the old one not be
reopened) at <https://sellercentral.amazon.com/developer/register>.

**Read this first.** Every answer must be true on the day it is submitted:
Amazon can audit against its whole Data Protection Policy. Each question below
has three parts:

- **Answer** and **Text to paste**: what to put in the form.
- **True today?**: whether it is already true, checked against the system on 2026-12-06.
- **Before you submit**: what still has to happen. Do not submit an answer whose list is not finished.

Where the text has a blank like `[this]`, only you know the fact. Fill it in or
delete the sentence; do not leave a claim in that you have not confirmed.

## Where things stand

| # | Question | Ready to answer Yes? |
|---|---|---|
| 1 | Incident reporting to security@amazon.com within 24 hours | After the plan is approved |
| 2 | Network security controls | **Not yet. Needs your facts. The weakest of the five.** |
| 3 | Password rules and MFA | After two-step sign-in is switched to required |
| 4 | Access restricted by job duties | Yes, today |
| 5 | Incident response plan: roles, 6-month reviews, 24-hour notification | After the plan is approved |

---

## 1. Does your incident response plan include reporting security incidents involving Amazon Information to security@amazon.com within 24 hours of detection?

**Answer:** Yes

**Text to paste:**

> Yes. FMG's Security Incident Response Plan (section 4) requires that any
> actual or suspected security incident that involves, or might involve, Amazon
> Information is reported by email to security@amazon.com within 24 hours of
> the time of detection. The report is sent by our named Incident Management
> Point of Contact and does not wait for the investigation to finish. It states
> when the incident was detected and began, what happened, which systems and
> what Amazon Information are affected, what has been done to contain it, and
> when the next update will follow. The time of detection is recorded when the
> incident record is opened, and every deadline runs from it. A copy of the
> report is kept with the incident record. FMG does not contact any regulator
> or customer on Amazon's behalf unless Amazon asks for it in writing.

**True today?** Not yet. The plan says all of this
(`docs/security/incident-response-plan.md`), but it is marked DRAFT and "not in
force".

**Before you submit:**
- [ ] Fill the plan's open items: backup lead, phone numbers and reporting email, Amazon seller ID, where incident records are kept.
- [ ] Approve the plan, date it, and remove the DRAFT status.
- [ ] Have every staff member read it.

---

## 2. Does your organization implement the following network security controls: firewalls, IDS/IPS, anti-virus/anti-malware and network segmentation?

**Answer:** Yes, but only once every blank below is filled with something true.

This is the question I can do least for. Nothing in the FMG Portal's code
decides it; it depends on how your accounts and computers are set up, which I
can't see. Below is the honest shape of the answer for a company with no
servers of its own, with a blank wherever the fact is yours.

**Text to paste:**

> Yes. FMG runs no servers or data centre of its own. Amazon Information is
> held only in our hosted application, and our controls are:
>
> Firewalls: the application runs on Vercel and its database on Supabase.
> Public traffic reaches only the application over HTTPS, behind Vercel's
> platform firewall and DDoS protection `[and a web application firewall with
> these rules: ...]`. The database accepts connections only over TLS
> `[and direct database connections are limited to these addresses: ...]`.
> Staff computers run a host firewall `[which one, and who checks it is on]`,
> and our office network sits behind `[router or firewall make/model]`.
>
> IDS/IPS: `[what detects and blocks intrusion: for example the hosting
> providers' intrusion detection, the office firewall's intrusion prevention,
> or an endpoint product]`. In the application, every change is written to an
> activity log with the person who made it, sign-in is locked for 30 minutes
> after 10 wrong passwords, and `[who reviews logs and alerts, and how often]`.
>
> Anti-virus/anti-malware: every computer used to reach FMG systems runs
> `[product, for example Microsoft Defender]` with real-time protection and
> automatic updates, `[and how you know it is on for every person]`.
>
> Network segmentation: the database is not reachable from the public internet
> except through the application's own access controls; the production
> environment is separate from development; staff computers have no direct
> network path to the database; `[and the office network keeps guest and
> staff devices apart]`.

**True today?** Unknown. What I could confirm from the code: all traffic is
HTTPS, the database refuses any table read that the access rules don't allow,
every change is logged with who made it, and the sign-in lock exists. I could
not confirm anything about the Vercel firewall settings, Supabase network
settings, staff computers, or the office network.

**Before you submit:**
- [ ] Vercel: confirm what the Firewall tab shows for the FMG project (DDoS protection is on by default; a web application firewall and custom rules are separate settings). Write down what is on.
- [ ] Supabase: confirm "Enforce SSL" is on, and whether network restrictions limit direct database connections.
- [ ] Every staff computer: anti-malware on with real-time protection, host firewall on, disk encrypted, automatic updates on. Record who checked and when.
- [ ] IDS/IPS: decide what you can truthfully name. If nothing detects or blocks intrusion on staff computers and the office network today, this is the gap to close before answering Yes (an endpoint protection product that includes it is the usual route for a company this size).
- [ ] Fishbowl: Amazon orders are keyed into Fishbowl, so it holds Amazon Information too, and the portal currently talks to it over an unencrypted connection. Confirm where the Fishbowl server runs and what protects it, or leave Amazon data out of the systems this answer covers.
- [ ] Keep the evidence (screenshots of each setting, dated) with the security documents.

---

## 3. Does your organization enforce password requirements including 12-character minimum with special characters, Multi-Factor Authentication (MFA), 365-day expiration, and annual rotation?

**Answer:** Yes

**Text to paste:**

> Yes. These rules are enforced by the system for every person with access;
> they are not left to the individual.
>
> Passwords must have at least 12 characters with an upper-case letter, a
> lower-case letter, a number and a special character, and may not contain any
> part of the person's name. A password cannot be one of the person's last 10.
> Every password expires 365 days after it was set, and the person must choose
> a new one before they can continue, so each is rotated at least annually. A
> password cannot be changed twice within one day. The rules are checked on the
> server when a password is set, so they cannot be bypassed from the browser.
>
> Multi-factor authentication is required for every account. Signing in takes
> the password and then a time-based one-time code from an authenticator app.
> Our servers refuse any request from a session that has not passed the second
> step.
>
> Sign-in to an account is locked for 30 minutes after 10 consecutive wrong
> passwords. Each person has their own account; accounts are never shared.
> `[Amazon Seller Central, Microsoft 365 and our other business accounts are
> also protected with their own two-step verification.]`

**True today?** Partly. The password rules, the 365-day expiry, the last-10
rule and the lockout are live. Two-step sign-in is built and live but
**optional**: the switch that makes it required for everyone is off, and
nobody on the team had it turned on when I checked. Until the switch is on,
"MFA is required" and "must choose a new one before they can continue" are not
true.

**Before you submit:**
- [ ] Set up two-step sign-in on your own account and confirm it works (it has never been tried on a real account).
- [ ] Have every team member set it up (Settings → Password & sign-in).
- [ ] Set `STAFF_SECURITY_ENFORCE=1` in Vercel and redeploy. From then on everyone must have two-step sign-in and a password set under the rules.
- [ ] Confirm the bracketed sentence about your other accounts, or delete it.

One limit to know, in case Amazon asks: staff and shoppers share one sign-in
system, so the 12-character rule is enforced by FMG's own screens and server,
not by the sign-in provider itself.

---

## 4. Does your organization restrict access to Amazon Information based on users' job duties or business functions?

**Answer:** Yes

**Text to paste:**

> Yes. Access is granted by role, and each role is limited to what that job
> needs. Amazon Information is available only to the Owner and Admin roles,
> who do the company's accounting; the Sales, Marketing, Operations, Investor
> and outside sales rep roles cannot see it. The restriction is enforced in
> four places: the page is not offered to other roles, the server refuses the
> request from any other role, our in-app assistant will not query the data
> for any other role, and the database itself refuses direct reads of the
> table.
>
> Every person has their own named account; accounts are never shared. Only an
> owner or admin can add a person or change a role. An owner reviews everyone
> who has access at least every 90 days, with each person's role and last
> sign-in, and signs the review off; each review is kept as a record. When a
> person leaves or no longer needs access, their access to FMG is removed
> immediately and their accounts in every other system are closed within 24
> hours, tracked on a checklist that records when each was closed.

**True today?** Yes, with one item outstanding. I confirmed all four layers in
the code and database. The review and offboarding processes are live, but no
review has been signed off yet, so "each review is kept as a record" has
nothing behind it until the first one is done.

**Before you submit:**
- [ ] Sign off the first access review (Settings → Team → Review access). Two admin accounts last signed in on 31 January 2026; decide whether they still need access.
- [ ] Approve the Access Management Policy (`docs/security/access-management.md`).

---

## 5. Does your organization maintain an incident response plan with defined roles, 6-month reviews, and 24-hour incident notification procedures?

**Answer:** Yes

**Text to paste:**

> Yes. FMG maintains a written Security Incident Response Plan, approved by
> the company's owner.
>
> Roles: the plan names an Incident Lead who runs the response, an Incident
> Management Point of Contact for Amazon, a backup for both, a technical
> responder, and a communications owner, and it requires every member of staff
> to report anything suspicious at once.
>
> Procedures: the plan defines what counts as an incident (including suspected
> ones), how staff report it internally, and what to do first for each kind:
> stolen or leaked credentials, unauthorized access, information sent or shown
> to the wrong people, a lost or stolen device, malware, loss or corruption of
> data, and a supplier's breach. It then sets out the response in order:
> record, assess, contain, preserve evidence with a chain of custody, notify,
> fix, and review. Any incident that involves or might involve Amazon
> Information is reported to security@amazon.com within 24 hours of detection.
> Each incident has a record with its description, timeline, remediation
> actions and corrective controls, kept and provided to Amazon on request.
>
> Reviews: the Incident Lead reviews and verifies the plan every six months and
> after any major change to our systems. Each review is logged with its date,
> who did it and what changed. All staff read the plan when they join and once
> a year after.

**True today?** Not yet, for the same reason as question 1: the plan is a
draft, the backup lead is "to be named", and no review has been logged.

**Before you submit:**
- [ ] Everything under question 1.
- [ ] Name the backup Incident Lead. The plan itself says there must never be a single point of failure.
- [ ] Put the first six-month review date in the plan's header and in your calendar (Key Dates can hold it).

---

## What is not in this draft

- **The other questions on the profile.** Amazon listed only these five as failed, but a new case means the whole profile is submitted again. Carry your earlier answers over unchanged unless they have stopped being true.
- **What data FMG will ask for.** If the roles you request include customers' personal information (names and addresses on orders), Amazon applies a heavier set of rules: encryption of that data at rest, a 30-day limit on keeping it, and no access from personal devices. None of that is built. If the goal is only settlement and financial reports, request only the roles that carry no personal information.
