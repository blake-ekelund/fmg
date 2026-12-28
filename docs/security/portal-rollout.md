# FMG staff sign-in and Amazon security review

## Staff

Keep an authenticator app handy. At [sign-in](https://app.fragrancemarketinggroup.com/auth/sign-in), enter the existing password. If setup is due, scan the QR code in the authenticator and enter its current six-digit code. Keep the code, QR image and setup key private. Use an authenticator with an approved recovery or backup method.

When prompted, choose a new password of 12 or more characters with upper and lowercase letters, a digit and a symbol. Avoid names and previously used passwords. Sign in again with the new password and a fresh code. The portal checks the previous ten passwords, normally allows one change per day and requires renewal within 365 days. Email recovery handles forgotten passwords and still requires an existing second factor.

Read each approved version in [Settings → Security plan](https://app.fragrancemarketinggroup.com/settings?section=security) and acknowledge it. If you suspect an incident, contact the lead immediately, preserve evidence and record the earliest detection time. If the lead cannot respond, escalate immediately to the listed backup or an FMG owner or administrator.

## Owners

1. Verify your own authenticator and new password by signing back in. Arrange a protected recovery method before replacing a device. For a lost factor, verify identity out of band. A different signed-in owner can reset the factor in Team. If the only owner is locked out, the authorized Supabase administrator must recover the factor through the identity provider. Do not share a login or disable the access controls.
2. Review [Team](https://app.fragrancemarketinggroup.com/settings?section=team), including inactive accounts and changes of job. Retain Amazon Payments access only for people with a documented need. Check Seller Central, hosting, database, accounting, email, integrations and service credentials separately. Remove unneeded access within 24 hours of a role change or departure.
3. In Security plan, check the incident lead’s name and monitored work email. The first form suggests the signed-in owner’s profile. Change it if someone else will lead the response. Read the procedures, verify the contact is reachable and confirm FMG can follow the plan. Choose **Approve plan** to share the work contacts and procedures with staff and record the review date. Review and verify every six months and after major changes. Backup details, phone numbers, IDs, records locations and notes are optional. Approval is internal and does not submit the Amazon application.
4. Under Supporting evidence, reference dated firewall and network diagrams, intrusion protection tests, managed and encrypted devices, staff training and access records, encrypted transport, and service credential ownership and rotation. These references are separate from incident plan approval. The earliest rotation date drives a reminder. Verify the full inventory and rotate on compromise. FMG does not change other services or certify that controls are in place.
5. For suspected Amazon exposure, email security@amazon.com within 24 hours of detection. Do not wait for confirmation. Record a case reference and detection time, send the message separately, and then record the sent message reference and time. The notification bell and dates support follow-up. They do not monitor for breaches or send mail.
6. Check all five answers against the [current policy](https://sellercentral.amazon.com/solution-provider/policy?policyType=DPP&locale=en_US) and your evidence before opening a new [Developer Profile case](https://sellercentral.amazon.com/developer/register). Do not reopen the rejected case. The previous draft answers are historical. Only request data needed for the integration. Inventory stays under Amazon control.

## Implementation notes

The staff setup check runs when FMG loads. Already-open tabs can require a refresh when an API refuses a pending setup. The session guard requires a verified TOTP factor, MFA session, and current portal password. Outside reps and shoppers do not use this staff enrollment gate. A password change outside FMG invalidates the staff password record until renewal. The sign-in lock covers the FMG sign-in endpoint. Verify upstream identity-provider controls separately.

Apply the records migration before deploying the app, and the staff policy migration after enrollment routes are available. The service role reads and appends records only. Restricted evidence remains outside the app. Owners can save a private draft without changing the current approved version. The in-app plan and review log are the current records. A code deployment does not approve any policy.
