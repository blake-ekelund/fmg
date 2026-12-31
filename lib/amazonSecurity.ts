/** Plan text is frozen into each approval, alongside the contacts and owner. */
export const PLAN = [
  [
    "Report a concern",
    "Staff watch for unusual sign-ins, security alerts, unexpected data changes and vendor warnings involving Amazon information in FMG, Seller Central, exports or connected systems. Record the earliest alert or observation and contact the incident lead immediately. Preserve evidence.",
  ],
  [
    "Escalate and coordinate",
    "The lead coordinates the response, assigns a technical responder and handles communications. If the lead cannot respond, immediately escalate to the listed backup or, if unavailable, an FMG owner or administrator. Whoever takes over assumes all lead duties, including notification.",
  ],
  [
    "Notify Amazon",
    "If Amazon information may be affected, the lead emails security@amazon.com within 24 hours of detection. Do not wait for confirmation. Include FMG’s contact, detection time, known impact and actions taken. Keep the sent message. FMG handles required regulatory notices and never speaks for Amazon without written authorization.",
  ],
  [
    "Contain and investigate",
    "The technical responder investigates each incident. For unauthorized access or stolen credentials, revoke sessions and keys, rotate credentials and check logs. For a disclosure, restrict access, identify recipients and request secure deletion. For lost devices or malware, revoke access and isolate affected devices. For data corruption, pause writes and verify backups. For a vendor breach, restrict the connection and obtain the vendor’s timeline.",
  ],
  [
    "Recover and document",
    "The responder fixes the cause and verifies safe recovery. The lead records the incident, impact, timeline, remediation and safeguards against recurrence. Keep evidence restricted, preserve originals, track who handled them and provide records to Amazon on request.",
  ],
  [
    "Review the plan",
    "An FMG owner reviews and verifies the procedures and contact every six months and after major changes to systems, infrastructure, security controls, operations, risks or suppliers.",
  ],
];

export const contactFields = {
  lead: "Incident lead",
  email: "Monitored work email",
};
export const optionalContactFields = {
  phone: "Lead’s work phone",
  backup: "Backup contact",
  backupEmail: "Backup’s work email",
  backupPhone: "Backup’s work phone",
  seller: "Amazon seller ID",
  developer: "Developer ID",
  evidence: "Restricted records location",
  review: "Review notes",
};
export const evidenceFields = {
  network: "Firewall, web protection, IDS/IPS and segmentation evidence",
  devices: "Managed device inventory, encryption and malware protection evidence",
  access: "Approved people, business need, training and offboarding evidence",
  transport: "Database, Fishbowl and other encrypted connection checks",
  keys: "Credential owners, encrypted storage and rotation log",
  rotation: "Oldest current credential’s last rotation",
};
export type Contacts = Record<keyof typeof contactFields | keyof typeof optionalContactFields, string>;
export type Controls = Record<keyof typeof evidenceFields, string>;
export const blankPlan: Contacts = {
  lead: "",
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
      payments: boolean;
      mfa: boolean;
      password: boolean;
      acknowledged: boolean;
      inactive: boolean;
    }[];
    history: { id: string; date: string; actor: string; summary: string }[];
    incidents: { id: string; reference: string; detected: string; due: string; notified: string | null }[];
    transport: "https" | "http" | "unknown";
    credentialsConfigured: boolean;
    listingSetup: string;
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

/** Never replace saved contacts or carry one review's notes into the next. */
export function planForEditor(
  latest: Entry | undefined,
  owner?: { name: string; email: string | null },
): Contacts {
  if (latest) {
    const saved = fields(latest.payload.contacts, blankPlan);
    return latest.kind === "approved" ? { ...saved, review: "" } : saved;
  }
  const name = owner?.name.trim() ?? "";
  return {
    ...blankPlan,
    lead: name === "No name" || name === owner?.email ? "" : name,
    email: owner?.email?.trim() ?? "",
  };
}

export function validateApproval(c: Contacts, confirmed: unknown) {
  if (confirmed !== true) throw new Error("Confirm the review before approving.");
  if (!c.lead || /^(tbd|n\/?a|unknown|pending|to be named|none|no name|[-.]+)$/i.test(c.lead))
    throw new Error("Name the incident lead before approving.");
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!email.test(c.email)) throw new Error("Enter a monitored work email for the incident lead.");
  if (c.backupEmail && !email.test(c.backupEmail))
    throw new Error("Correct the optional backup email or leave it blank.");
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
      const values = body.fields;
      if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("Check the form.");
      // An abbreviated form can omit optional details. Never infer the required approval contact.
      const c = fields({ ...planForEditor(previous), lead: "", email: "", ...values }, blankPlan);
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
