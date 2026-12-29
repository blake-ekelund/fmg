/** Server policy. The profile IDs come from the verified FMG session.
 *  Never grant settlement access by display name, client input or role alone. */
const settlementUsers = new Set([
  "6ac302b8-72e2-4595-a960-8b3d429c5266", // Blake, operations
  "9cd4e0ad-ae24-451b-9bbf-332b4e4dfad5", // Julie, settlement accounting
]);

export function canUseAmazonPayments(id?: string | null, access?: string | null): boolean {
  return !!id && settlementUsers.has(id) && (access === "owner" || access === "admin");
}

type Recipient = { id: string; access: string | null; email: string | null };

export function allPaymentRecipientsAllowed(recipients: string[], profiles: Recipient[]): boolean {
  const allowed = new Set(
    profiles
      .filter((p) => canUseAmazonPayments(p.id, p.access))
      .map((p) => p.email?.trim().toLowerCase())
      .filter(Boolean),
  );
  return (
    recipients.length > 0 && recipients.every((email) => !!email && allowed.has(email.trim().toLowerCase()))
  );
}
