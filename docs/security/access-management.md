# Access Management Policy

> Historical working draft from December 6. See the [portal rollout guide](portal-rollout.md) and Settings → Security plan for the current controls and approval status. Verify every claim again before submission.

**Fragrance Marketing Group (FMG)**

| | |
|---|---|
| Status | DRAFT. In force once the owner approves it. |
| Policy owner | Blake Ekelund (owner) |
| Version | 0.1, 2026-12-06 |
| Reviewed | Every six months, with the Security Incident Response Plan |

This says who may have access to FMG's systems, how sign-in is protected, how
access is reviewed, and how it is taken away. It is written to meet section 1.2
(access management) of Amazon's Data Protection Policy. Each rule below names
where it is enforced, so it can be checked.

## 1. Who gets access

- Access is given by role, and each role sees only what the job needs. Roles: Owner, Admin, User, Sales, Marketing, Operations, Investor, and Outside rep (Rep Portal only).
- Every person has their own account. Accounts are never shared.
- Only an owner or admin can add someone or change a role (Settings → Team).
- **Amazon Information** (settlement reports and anything else from Amazon) is open to owners and admins only.

## 2. Signing in

| Rule | Where it is enforced |
|---|---|
| Passwords: at least 12 characters, with upper case, lower case, a number and a special character; no part of the person's name | `lib/passwordPolicy.ts`, checked on the server in `lib/staffSecurity.ts` |
| A password can't be one of the person's last 10 | `staff_password_state` |
| A password runs out after 365 days and can't be changed twice in one day | `lib/staffSecurity.ts` |
| Two-step sign-in (a code from an authenticator app) for everyone | Supabase TOTP; required for all staff when `STAFF_SECURITY_ENFORCE=1` |
| Ten wrong passwords in a row lock sign-in for 30 minutes | `lib/signInLock.ts`, `staff_sign_in_attempts` |

## 2a. The computers used

Amazon Information is opened only on a computer that is onboarded to Microsoft
Defender for Business, with anti-malware and the firewall on, the disk
encrypted and automatic updates on. It is never opened on a shared family
computer or a public computer. A person is given the owner or admin role only
after their computer is onboarded. Setup and the list of computers:
`endpoint-protection-setup.md`.

## 3. Reviewing access: every 90 days

An owner reviews everyone who can sign in at least every 90 days (Settings →
Team → **Review access**): each person's role, when they last signed in, and
whether two-step sign-in is on. The owner chooses Keep or Remove for each
person and signs the review off. Each sign-off is saved with the list as it was
that day (`access_reviews`), and FMG reminds owners from 14 days before the
next one is due.

## 4. Taking access away: within 24 hours

When someone leaves, or no longer needs access for their job, **all of their
access is removed within 24 hours** of them leaving or of FMG being told.

1. An owner or admin removes them on Settings → Team and records when they left. Their FMG access (role, two-step sign-in, connected mailbox) is removed at that moment.
2. FMG opens a checklist of every other system: Microsoft 365, Fishbowl, QuickBooks, Amazon Seller Central, Faire, MarketTime, Point B, Stripe, other external store or messaging accounts, Facebook/Instagram/Canva, GitHub/Vercel/Supabase, shared logins (passwords changed), and company devices returned.
3. Each line is marked Closed or Didn't have it, with the time and who marked it. FMG shows how much of the 24 hours is left and reminds owners until the checklist is finished.

The record (`staff_offboardings`) keeps when the person left, when FMG access
was removed, when each system was closed, and whether it was all inside the 24
hours. It is given to Amazon on request.

If a removed person later needs access again, an owner or admin gives a role
back from their offboarding record (Settings → Team → Removed people). The
record keeps who did it, when, and as what role.

A change of job that needs less access is handled the same day by changing the
person's role.

## 5. Records

Access reviews and offboarding records are kept for the life of FMG's Amazon
developer agreement and at least 12 months after it ends. Both download as a
spreadsheet file from Settings → Team.

## Open items before this policy can be approved

- [ ] Turn on required two-step sign-in for all staff (`STAFF_SECURITY_ENFORCE=1`) once every person has set it up.
- [ ] Sign off the first access review.
- [ ] Finish `endpoint-protection-setup.md` for every owner and admin computer (section 2a is not true until then).
- [ ] Check the list of other systems in section 4 against what FMG actually uses, and correct it in `lib/offboarding.ts`.
- [ ] Owner approval, with the date.
