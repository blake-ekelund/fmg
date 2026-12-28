/** Plan text is frozen into each approval, alongside the contacts and owner. */
export const PLAN = [
  [
    "Scope and reporting",
    "Protect Amazon information in Seller Central, settlements, exports, FMG, connected business systems and staff devices. Immediately call the lead and follow up in writing about any suspected or actual exposure, loss, alteration or unauthorized access. Record the earliest detection time, including a staff observation or automated alert. Escalate to the backup if the lead is unreachable within two hours or a deadline is at risk.",
  ],
  [
    "Roles",
    "The incident lead coordinates containment, technical response, records, external communications and contact with Amazon. The backup takes over all duties if necessary. Staff preserve evidence and immediately report concerns. The lead designates a technical responder to isolate affected systems and investigate.",
  ],
  [
    "Notify Amazon",
    "If Amazon information is or may be involved, the lead or backup emails security@amazon.com within 24 hours of detection. Do not wait for confirmation. Include FMG, available seller and developer IDs, a contact, detection time, incident timeline, affected data and systems, containment and the next update. Retain the sent message. Handle other required notices separately. Never speak on Amazon’s behalf without written authorization.",
  ],
  [
    "Contain and investigate",
    "For stolen credentials or unauthorized access, revoke sessions and affected keys, rotate credentials and inspect audit logs. For a disclosure, restrict access, record the audience and request secure deletion. For lost devices or malware, isolate the device and revoke access. For corruption, pause writes and check backups. For a vendor incident, restrict the integration and obtain the vendor’s timeline.",
  ],
  [
    "Evidence and recovery",
    "Keep a restricted record of the timeline, scope, remediation, communications and evidence custody including collector, date, source and transfers. Preserve originals. Fix the cause, validate recovery and monitor for at least a week. Within 14 days of closure document corrective actions and verify the plan. Retain compliance records through the agreement and at least 12 months after it ends, subject to applicable data deletion requirements.",
  ],
  [
    "Access and devices",
    "Grant only the minimum access each job needs. Use named accounts, MFA, approved managed devices and encrypted connections. Limit Amazon Payments to owners and admins with a documented accounting need. Review people and service accounts quarterly. Remove access within 24 hours of termination or role change and immediately on suspected compromise. The owner maintains the evidence.",
  ],
  [
    "Protection and review",
    "Maintain firewall and web filtering, intrusion detection and prevention, segmentation, malware protection, encrypted devices, restricted local administration, removable media controls and a screen lock within 15 minutes. Store credentials encrypted, assign an owner and rotate at least every 12 months and on compromise. Train authorized users on joining and annually. The lead verifies contacts and walks through a scenario every six months and after major changes. Record each review.",
  ],
];

export const contactFields = {
  lead: "Incident lead and Amazon contact",
  phone: "Lead’s work phone",
  email: "Incident reporting email",
  backup: "Backup lead and Amazon contact",
  backupPhone: "Backup’s work phone",
  backupEmail: "Backup’s work email",
  evidence: "Restricted incident records location",
  seller: "Amazon seller ID",
  developer: "Developer ID, if issued",
  review: "Scenario reviewed, findings and changes",
};
export const evidenceFields = {
  network: "Firewall, web protection, IDS/IPS and segmentation evidence",
  devices: "Managed device inventory, encryption and malware protection evidence",
  access: "Approved people, business need, training and offboarding evidence",
  transport: "Database, Fishbowl and other encrypted connection checks",
  keys: "Credential owners, encrypted storage and rotation log",
  rotation: "Oldest current credential’s last rotation",
};
export type Contacts = Record<keyof typeof contactFields, string>;
export type Controls = Record<keyof typeof evidenceFields, string>;
export const blankPlan: Contacts = {
  lead: "Blake Ekelund",
  phone: "",
  email: "",
  backup: "",
  backupPhone: "",
  backupEmail: "",
  evidence: "",
  seller: "",
  developer: "",
  review: "",
};
export const blankControls: Controls = {
  network: "",
  devices: "",
  access: "",
  transport: "",
  keys: "",
  rotation: "",
};
export type Entry = {
  id: string;
  created_at: string;
  actor_id: string;
  kind: "draft" | "approved" | "ack" | "controls" | "incident" | "notified";
  previous_id: string | null;
  payload: Record<string, unknown>;
};
export type ActivePlan = {
  id: string;
  date: string;
  due: string;
  contacts: Pick<Contacts, "lead" | "phone" | "email" | "backup" | "backupPhone" | "backupEmail">;
  text: string[][];
};
export type SecurityData = {
  owner: boolean;
  active: ActivePlan | null;
  acknowledged: boolean;
  private?: {
    plan: Contacts;
    planId: string | null;
    controls: Controls;
    controlsId: string | null;
    reviewDue: string | null;
    staff: {
      name: string;
      access: string;
      mfa: boolean;
      password: boolean;
      acknowledged: boolean;
      inactive: boolean;
    }[];
    history: { id: string; date: string; actor: string; summary: string }[];
    incidents: { id: string; reference: string; detected: string; due: string; notified: string | null }[];
    transport: "https" | "http" | "unknown";
    credentialsConfigured: boolean;
  };
};

export const day = 86400000;
export const notificationDue = (detected: string) => new Date(Date.parse(detected) + day).toISOString();
export function monthsAfter(date: string, months: number) {
  const d = new Date(date);
  const n = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(n, last));
  return d.toISOString();
}

export function fields<T extends Record<string, string>>(input: unknown, template: T): T {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Check the form.");
  return Object.fromEntries(
    Object.keys(template).map((k) => {
      const value = (input as Record<string, unknown>)[k];
      if (typeof value !== "string" || value.length > 1000)
        throw new Error("Use up to 1,000 characters per field.");
      return [k, value.trim()];
    }),
  ) as T;
}

export function validateApproval(c: Contacts, confirmed: unknown) {
  if (confirmed !== true) throw new Error("Confirm the review before approving.");
  for (const k of Object.keys(contactFields) as (keyof Contacts)[]) {
    if (k !== "developer" && (!c[k] || /^(tbd|n\/?a|unknown|pending|to be named|none|[-.]+)$/i.test(c[k])))
      throw new Error("Complete “" + contactFields[k] + "” before approving.");
  }
  if (
    c.lead.toLowerCase() === c.backup.toLowerCase() ||
    c.email.toLowerCase() === c.backupEmail.toLowerCase()
  )
    throw new Error("Use a distinct backup person and email.");
  if (![c.email, c.backupEmail].every((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))
    throw new Error("Check both work email addresses.");
  const numbers = [c.phone, c.backupPhone].map((p) => p.replace(/\D/g, ""));
  if (numbers.some((n) => n.length < 7 || n.length > 16) || numbers[0] === numbers[1])
    throw new Error("Enter distinct work phone numbers for both contacts.");
  if (c.review.length < 12) throw new Error("Record the scenario tested and outcome.");
}

export function staffPlan(e?: Entry): ActivePlan | null {
  if (!e || e.kind !== "approved") return null;
  const { lead, phone, email, backup, backupPhone, backupEmail } = fields(e.payload.contacts, blankPlan);
  return {
    id: e.id,
    date: e.created_at,
    due: monthsAfter(e.created_at, 6),
    text: e.payload.text as string[][],
    contacts: { lead, phone, email, backup, backupPhone, backupEmail },
  };
}

export function actionRecord(
  body: Record<string, unknown>,
  rows: Entry[],
  actor: string,
  owner: boolean,
  now = Date.now(),
) {
  const active = rows.find((e) => e.kind === "approved");
  const previous = rows.find((e) => e.kind === "approved" || e.kind === "draft");
  const check = (id?: string) => {
    if (body.previous !== (id ?? null)) throw new Error("This record has changed. Reload before continuing.");
    return id ?? null;
  };
  const record = (kind: Entry["kind"], previous_id: string | null, payload: Entry["payload"]) => ({
    kind,
    actor_id: actor,
    previous_id,
    payload,
  });
  if (body.action === "ack" && active) return record("ack", check(active.id), {});
  if (!owner) throw new Error("Only owners can change these records.");
  switch (body.action) {
    case "draft":
    case "approved": {
      const c = fields(body.fields, blankPlan);
      if (body.action === "approved") validateApproval(c, body.confirmed);
      return record(body.action, check(previous?.id), { contacts: c, text: PLAN });
    }
    case "controls": {
      const c = fields(body.fields, blankControls);
      if (
        c.rotation &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(c.rotation) ||
          !Number.isFinite(Date.parse(c.rotation)) ||
          new Date(c.rotation).toISOString().slice(0, 10) !== c.rotation ||
          Date.parse(c.rotation) > now)
      )
        throw new Error("Check the rotation date.");
      return record("controls", check(rows.find((e) => e.kind === "controls")?.id), c);
    }
    case "incident":
    case "notified": {
      const event = rows.find((e) => e.kind === "incident" && e.id === body.previous);
      const reference = String(body.reference ?? "").trim();
      const stamp = Date.parse(String(body.time ?? ""));
      if (!reference || reference.length > 160 || !Number.isFinite(stamp) || stamp > now)
        throw new Error("Enter a short evidence reference and an actual time.");
      const payload = { reference, time: new Date(stamp).toISOString() };
      if (body.action === "incident") return record("incident", null, payload);
      if (!event || stamp < Date.parse(String(event.payload.time)) || body.confirmed !== true)
        throw new Error("Confirm the actual notification and check its time.");
      return record("notified", event.id, payload);
    }
    default:
      throw new Error("Unknown action.");
  }
}
