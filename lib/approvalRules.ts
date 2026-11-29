/**
 * Approval numbers shared by the server (lib/approvals.ts) and the browser.
 * Kept apart from lib/approvals.ts, which imports the service-role client and
 * must never be bundled into a page.
 */

/** Days of notice the approver gets before a blog post's publish date. */
export const APPROVAL_LEAD_DAYS = 3;
