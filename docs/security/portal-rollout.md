# FMG staff sign-in and Amazon security review

## Staff

Keep an authenticator app handy. At [sign-in](https://app.fragrancemarketinggroup.com/auth/sign-in), enter the existing password. If setup is due, scan the QR code in the authenticator and enter its current six-digit code. Keep the code, QR image and setup key private. Use an authenticator with an approved recovery or backup method.

When prompted, choose a new password of 12 or more characters with upper and lowercase letters, a digit and a symbol. Avoid names and previously used passwords. Sign in again with the new password and a fresh code. The portal checks the previous ten passwords, normally allows one change per day and requires renewal within 365 days. Email recovery handles forgotten passwords and still requires an existing second factor.

Read each approved version in [Settings → Security plan](https://app.fragrancemarketinggroup.com/settings?section=security) and acknowledge it. If you suspect an incident, contact the lead immediately, preserve evidence and record the earliest detection time. If the lead cannot respond, escalate immediately to the listed backup or an FMG owner or administrator.

## Owners

1. Verify your own authenticator and new password by signing back in. Arrange a protected recovery method before replacing a device. For a lost factor, verify identity out of band. A different signed-in owner can reset the factor in Team. If the only owner is locked out, the authorized Supabase administrator must recover the factor through the identity provider. Do not share a login or disable the access controls.
2. Review [Team](https://app.fragrancemarketinggroup.com/settings?section=team), including inactive accounts and changes of job. Amazon Payments requires an authenticated staff identity on the settlement access list and an owner or admin role. Blake handles operations and Julie handles accounting. Brooke works on product listings, images and the catalog only. Karen has no Amazon duties. Review the Payments column in Settings → Security plan and check the list in `lib/amazonPaymentAccess.ts` whenever duties change. A new admin or a replacement account has no settlement access by default. Check Seller Central, hosting, database, accounting, email, integrations and service credentials separately. Remove unneeded access within 24 hours of a role change or departure.
3. In Security plan, check the incident lead’s name and monitored work email. The first form suggests the signed-in owner’s profile. Change it if someone else will lead the response. Read the procedures, verify the contact is reachable and confirm FMG can follow the plan. Choose **Approve plan** to share the work contacts and procedures with staff and record the review date. Review and verify every six months and after major changes. Backup details, phone numbers, IDs, records locations and notes are optional. Approval is internal and does not submit the Amazon application.
4. Under Supporting evidence, reference dated firewall and network diagrams, intrusion protection tests, managed and encrypted devices, staff training and access records, encrypted transport, and service credential ownership and rotation. These references are separate from incident plan approval. The earliest rotation date drives a reminder. Verify the full inventory and rotate on compromise. FMG does not change other services or certify that controls are in place.
5. For suspected Amazon exposure, email security@amazon.com within 24 hours of detection. Do not wait for confirmation. Record a case reference and detection time, send the message separately, and then record the sent message reference and time. The notification bell and dates support follow-up. They do not monitor for breaches or send mail.
6. Check all five answers against the [current policy](https://sellercentral.amazon.com/solution-provider/policy?policyType=DPP&locale=en_US) and your evidence before opening a new [Developer Profile case](https://sellercentral.amazon.com/developer/register). Do not reopen the rejected case. The previous draft answers are historical. Only request data needed for the integration. Inventory stays under Amazon control.

## Amazon Developer Profile for FMG's own products

Use a **private seller application** and request **Product Listing** alone on the
[Developer Profile](https://sellercentral.amazon.com/developer/register). Select
the same single role for the application after approval. Check both screens
separately. Changing the portal does not change Amazon's role grants.

Suggested description of intended use

> Fragrance Marketing Group will use an internal application to match our own
> existing Amazon listings by seller SKU and maintain product titles, bullet
> points, descriptions and product photos. Amazon manages inventory. We do
> not request pricing, fulfillment, orders, buyer information or financial
> reports through this integration.

The read-only connection check requests listing summaries and compares SKUs
when FMG product numbers are available. No raw payload logging, marketplace
writes or report downloads. The Product Listing role covers more operations
than this check uses. Keep any future publishing limited to approved content
fields on an existing listing. Manual settlement uploads remain a separate
accounting workflow with their existing controls.

Before opening the new case, verify the five items from the denial.

1. Verify the designated lead can notify security@amazon.com within 24 hours
   of detection. Keep a record of notices.
2. Keep evidence of network firewalls, web protection, intrusion detection
   and prevention or equivalent protection, segmentation, and malware
   protection. Include managed, encrypted computers with restricted removable
   storage, controlled administrator access and a lock within 15 minutes.
3. Verify actual MFA and password rules across the systems in use, plus
   account lockout, monitoring and credential rotation.
4. Record approved staff, duties, annual security training, quarterly access
   reviews and removal of unneeded access within 24 hours. Keep access
   blocked for anyone whose setup or training is incomplete.
5. Confirm the approved incident procedures and assigned responsibilities
   match current practice. Review every six months and after major changes.

Also verify the general policy for the actual data flow, including management's
annual risk review, data origin, retention and deletion, protected credentials
and encrypted transport. Keep Amazon information out of unverified connections.
Use a **new case** with accurate answers. The earlier draft is historical.

[Amazon role mappings](https://developer-docs.amazon.com/sp-api/docs/role-mappings)
 · [Listing summaries](https://developer-docs.amazon.com/sp-api/reference/searchlistingsitems)
 · [Data Protection Policy](https://sellercentral.amazon.com/mws/static/policy?documentType=DPP&locale=en_US)

## Implementation notes

The staff setup check runs when FMG loads. Already-open tabs can require a refresh when an API refuses a pending setup. The session guard requires a verified TOTP factor, MFA session, and current portal password. Outside reps and shoppers do not use this staff enrollment gate. A password change outside FMG invalidates the staff password record until renewal. The sign-in lock covers the FMG sign-in endpoint. Verify upstream identity-provider controls separately.

Apply the records migration before deploying the app, and the staff policy migration after enrollment routes are available. The service role reads and appends records only. Restricted evidence remains outside the app. Owners can save a private draft without changing the current approved version. The in-app plan and review log are the current records. A code deployment does not approve any policy.
