export type CampaignInfo = {
  id: string;
  subject_template: string | null;
  brand: string | null;
  campaign_date: string;
  is_test: boolean;
  status: string;
};

export type UnsentRecipient = {
  recipient_id: string;
  customer_ref: string;
  customer_name: string | null;
  customer_type: string;
  email: string | null;
  status: "skipped" | "failed";
  reason: string;
  reason_source: string;
  detail: string | null;
  also_sent: boolean | null;
};

export type RecipientPage = {
  campaign: CampaignInfo;
  rows: UnsentRecipient[];
  next: string | null;
};

export function sortRecipients(rows: UnsentRecipient[]) {
  return rows.sort((a, b) => a.status.localeCompare(b.status)
    || a.reason.localeCompare(b.reason)
    || (a.customer_name ?? "").localeCompare(b.customer_name ?? "")
    || a.recipient_id.localeCompare(b.recipient_id));
}

export function addressesWithoutSend(rows: UnsentRecipient[]) {
  const groups = new Map<string, UnsentRecipient[]>();
  for (const row of rows) {
    const key = row.email?.trim().toLowerCase();
    if (!key || row.also_sent !== false) continue;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return groups;
}
