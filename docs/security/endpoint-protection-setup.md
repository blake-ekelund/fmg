# Protecting the computers that reach Amazon Information

> Historical working draft from December 6. See the [portal rollout guide](portal-rollout.md) and Settings → Security plan for the current controls and approval status. Verify every claim again before submission.

**Fragrance Marketing Group (FMG)** · Setup guide, 2026-12-06 · Not yet done

Decision (Blake, 2026-12-06): the computers used by people who can reach Amazon
Information are protected with **Microsoft Defender for Business**. This is
what makes the answer to Amazon's network-controls question true for the
team's computers; see `amazon-developer-profile-answers.md`, question 2.

The product facts below were checked against Microsoft's own documentation on
2026-12-06 (learn.microsoft.com/defender-business: requirements, onboarding,
overview). Prices were not stated there; check them when you buy.

## Read before buying

**Windows Home is not supported.** Defender for Business onboards Windows 10
or 11 **Pro, Business or Enterprise**, and Mac (the three most recent
releases). Blake's computer runs **Windows 11 Home**, so it must be upgraded to
Pro first (Settings → System → Activation → Upgrade your edition; a one-time
paid upgrade from Microsoft). Check every other computer on the list the same
way before buying licences: Settings → System → About → "Edition".

**It puts a personal computer under company management.** The onboarding
script joins the computer to FMG's Microsoft account (Entra ID) and enrolls it
in Intune. FMG can then see the device's security state and apply security
settings to it. Each person should know that before agreeing. If someone would
rather not, the clean alternative for that person is a separate computer used
only for FMG work.

## Who is in scope

Only people whose role can open Amazon Information: owners and admins. On
2026-12-06 that was four accounts, two of which had not signed in since
31 January 2026.

- [ ] Sign off the first access review (Settings → Team → Review access) and remove anyone who doesn't need Amazon data. The people left are the list.

| Person | Computer | Edition (must be Pro/Business/Enterprise, or Mac) | Onboarded on | Disk encrypted | Checked by |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |

## Steps

### 1. Licences
- [ ] In the Microsoft 365 admin center (<https://admin.microsoft.com>), buy **Microsoft Defender for Business** (standalone) for each person on the list. It is also included in Microsoft 365 Business Premium, if you would rather move those people to that plan.
- [ ] Assign a licence to each person.
- [ ] Give yourself the **Security Administrator** role (Microsoft Entra ID roles), so you can manage devices and policies in the Defender portal.

### 2. Each computer
- [ ] Confirm the edition; upgrade Windows Home to Pro if needed.
- [ ] Install pending Windows updates.
- [ ] Onboard it. For a handful of Windows computers Microsoft's "local script" method is the simplest:
  1. Go to <https://security.microsoft.com> and sign in.
  2. Settings → Endpoints → under Device management, **Onboarding**.
  3. Choose **Windows 10 and 11**, connectivity type **Streamlined**, deployment method **Local script**, then **Download onboarding package**.
  4. On the computer, extract the package. It contains `WindowsDefenderATPLocalOnboardingScript.cmd`.
  5. Open Command Prompt **as an administrator** and run that file.
  6. Run Microsoft's detection test from the same onboarding page; an alert should appear in the portal within about 10 minutes.
  - Mac: the person enrolls their own Mac through the Company Portal app (<https://portal.manage.microsoft.com>), following the Mac tab on the same onboarding page.
- [ ] Remove other anti-virus products that are installed but switched off or expired (Blake's has McAfee in that state), so there is one product and it is on.
- [ ] Turn on disk encryption: BitLocker on Windows Pro (Settings → Privacy & security → Device encryption, or search "Manage BitLocker"), FileVault on Mac. Save the recovery key somewhere safe that is not on that computer.
- [ ] Turn on automatic updates, and a screen lock after 15 minutes or less.

### 3. Policies, in the Defender portal
- [ ] Device configuration → **Next-generation protection**: real-time protection on, cloud-delivered protection on, for all onboarded devices. (The default policy does this; confirm it is applied.)
- [ ] Device configuration → **Firewall**: on for domain, private and public networks, inbound connections blocked by default.
- [ ] Settings → Email notifications: send alerts to the Incident Lead's address, so an alert reaches a person. This ties it to the incident response plan.

### 4. Evidence
- [ ] A dated screenshot of the Defender portal's device list showing each computer onboarded and healthy.
- [ ] A dated screenshot of the two policies.
- [ ] Fill in the table above.
- [ ] Keep all of it with the incident records (location to be decided in the incident response plan).

### 5. Keeping it true
- [ ] At each 90-day access review, open the Defender device list and confirm every person kept still has a healthy, onboarded computer. Note it in the review's notes.
- [ ] A new owner or admin gets a licence and an onboarded computer **before** their role is given.
- [ ] When someone is removed, their computer is taken off the device list (the offboarding checklist's "Microsoft 365" line).

## What this covers, in Amazon's terms

| Amazon asks for | Covered by |
|---|---|
| Anti-virus / anti-malware | Next-generation protection, confirmed centrally to be on and current |
| Firewall | Windows Firewall, switched on and checked by the firewall policy |
| IDS / IPS | Endpoint detection and response, attack surface reduction, and automated investigation and remediation on the computers; Vercel Firewall and its attack mitigation for the application |
| Network segmentation | Not provided by this product. It comes from the hosted side: the database is separate from the application and unreachable from staff computers, and Amazon data is limited to owners and admins |
