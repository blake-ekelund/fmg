import {
  Route,
  ArrowRight,
  FileSpreadsheet,
  Sparkles,
  Server,
  Barcode,
  PackageCheck,
  Hash,
  HelpCircle,
  AlertTriangle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { Card, Mono, SectionHeader, StatusPill, type Status } from "./TechnicalRoadmapPage";

/**
 * Product Creation Roadmap — owner/admin reference for the project "New
 * product setup from the portal (Fishbowl + GS1)". Static content, like the
 * Technical Roadmap. The rules it summarises are in
 * docs/new-product-setup-rules.md, taken from a read-only pull of Fishbowl's
 * part and product tables on 2026-12-05. Update the phase statuses here as
 * each phase lands.
 */

const PHASES: { n: number; title: string; status: Status; target: string; body: React.ReactNode }[] = [
  {
    n: 1,
    title: "Write down the rules",
    status: "in-progress",
    target: "Draft written Dec 5. Waiting on Blake and Julie to sign off.",
    body: (
      <>
        One rule sheet the portal will follow: the part number pattern, which kinds get a UPC and a
        Fishbowl Product, the fixed answers for Fishbowl and GS1, and who may create products. Five
        decisions are still open (below).
      </>
    ),
  },
  {
    n: 2,
    title: "Template and Sage review (drafts only)",
    status: "in-progress",
    target: "Built Dec 16. Left: Sage working out the part number, which needs Phase 1 signed off",
    body: (
      <>
        Download an Excel template from Products, fill one row per product, attach it to Sage. Sage
        refuses a part number or UPC already in use and shows a review card. Applying it adds the
        products, unpublished. Sage can also copy old codes to new ones, and product pages have a
        Duplicate button. You type the part numbers for now. Nothing goes to Fishbowl or GS1 yet.
      </>
    ),
  },
  {
    n: 3,
    title: "Prove Fishbowl accepts a Part and a Product",
    status: "planned",
    target: "Can run alongside Phase 2",
    body: (
      <>
        Today the portal only reads from Fishbowl and sends orders and customers. Create one
        throwaway Part and its Product through Fishbowl&apos;s import, read it back, check nothing
        else moved, have Julie look at it on the Fishbowl screens, then make it inactive.
      </>
    ),
  },
  {
    n: 4,
    title: "GS1: get access and prove one UPC",
    status: "investigate",
    target: "First: check how many UPCs are left",
    body: (
      <>
        Find out whether the GS1 US account includes Data Hub API access and request a key for the
        portal (never Julie&apos;s sign-in). Test one product and get its UPC back. If GS1 will not
        give API access, the portal shows the exact values to type into GS1 and a box to paste the
        UPC back.
      </>
    ),
  },
  {
    n: 5,
    title: "One button: Fishbowl → GS1 → Fishbowl",
    status: "planned",
    target: "Needs: Phases 2, 3 and 4",
    body: (
      <>
        From a draft, <strong>Create product</strong> runs the steps in order and shows each
        one&apos;s status. A failed step stops, says what to do, and can be retried without making
        duplicates. Fill and component parts skip the UPC and the Product.
      </>
    ),
  },
  {
    n: 6,
    title: "Pilot with Julie, then roll out",
    status: "planned",
    target: "Needs: Phase 5",
    body: (
      <>
        Julie sets up the next 3 to 5 real products from the portal and checks each one by hand in
        Fishbowl and GS1. Then the guide page, a What&apos;s new entry, an Activity Log line per
        creation, and the permission rule.
      </>
    ),
  },
];

const FLOW: { icon: LucideIcon; title: string; body: React.ReactNode }[] = [
  {
    icon: FileSpreadsheet,
    title: "Fill in the template",
    body: <>One row per product. Line, type, kind and fragrance are drop-downs, so only listed codes can be picked.</>,
  },
  {
    icon: Sparkles,
    title: "Attach it to Sage",
    body: <>Sage builds each part number, checks every row against the rules and against Fishbowl, and shows what it will create and what it refuses.</>,
  },
  {
    icon: Server,
    title: "Part created in Fishbowl",
    body: <>Number, description, part type, UOM and location group.</>,
  },
  {
    icon: Barcode,
    title: "UPC from GS1",
    body: <>Finished goods and testers only. Brand, SKU, CPG, Each, consumer Yes, variable measure No, shipping only No.</>,
  },
  {
    icon: PackageCheck,
    title: "Finished in Fishbowl",
    body: <>The UPC goes on the Part and its description, and the Product is created with SKU = part number. The product then shows in FMG Products.</>,
  },
];

const KINDS: { code: string; kind: string; type: string; where: string; product: string; upc: string }[] = [
  { code: "00", kind: "Finished good", type: "Inventory", where: "Point B Solutions", product: "Yes", upc: "Yes" },
  { code: "01", kind: "Tester", type: "Inventory", where: "Point B Solutions", product: "Yes", upc: "Yes (to confirm)" },
  { code: "99", kind: "Fill", type: "Non-Inventory", where: "None", product: "No", upc: "No" },
  { code: "02–10", kind: "Labels, tubes, boxes, tags, bags", type: "Inventory", where: "Kapra or FMG (to confirm)", product: "No", upc: "No" },
  { code: "96", kind: "Shipper (UOM Box)", type: "Inventory", where: "Kapra or FMG (to confirm)", product: "No", upc: "No" },
];

const DECISIONS: React.ReactNode[] = [
  <>Do testers keep getting their own UPC and Product? 82 of 100 active testers have one today.</>,
  <>Which location group do components default to? They sit at Kapra Cosmetics or FMG today, not Point B.</>,
  <>Tester-fill parts end in <Mono>T</Mono> (<Mono>112-99-01T</Mono>), which breaks the pattern. Keep that one suffix, or stop making them?</>,
  <>Leave displays, prepacks, kits, BULK and FREE TESTER parts manual in the first version?</>,
  <>Who may create: owners, admins and Julie. That is tighter than Products today, where every role except customer care can edit.</>,
];

const MISTAKES: { part: string; problem: string }[] = [
  { part: "123-00-01", problem: "Product UPC is Hot Mess's (123-00-06). The description has the right one." },
  { part: "112-00-06, 112-00-07", problem: "Both products carry the same UPC." },
  { part: "131-00-05", problem: "Product UPC differs from the one in the description." },
  { part: "125-00-12, 410-00-07, 411-00-06", problem: "Product UPC mistyped (extra, missing or wrong digit)." },
  { part: "131-00-04", problem: "Product UPC field holds the description text." },
  { part: "124-00-06, 102-00-01", problem: "SKU is not the part number (120-00-06 and 102-0001)." },
];

export default function ProductCreationRoadmapPage() {
  return (
    <div className="px-4 md:px-8 py-6 md:py-8 max-w-[1100px] mx-auto space-y-8">
      <PageMeta
        title="Product Creation Roadmap"
        description="The plan for setting up new products from the portal: Fishbowl Part and Product, plus the GS1 UPC."
      />

      {/* Phases */}
      <section className="space-y-3">
        <SectionHeader icon={Route} title="Roadmap" sub="Six phases, in order. Nothing is built yet." />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PHASES.map((p) => (
            <Card key={p.n} className="p-4 flex flex-col">
              <div className="flex items-center justify-between">
                <div className="h-7 w-7 rounded-lg bg-gray-900 text-white text-xs font-semibold flex items-center justify-center">
                  {p.n}
                </div>
                <StatusPill status={p.status} />
              </div>
              <h3 className="text-sm font-semibold text-gray-900 mt-3">{p.title}</h3>
              <p className="text-xs text-gray-600 mt-1.5 leading-relaxed flex-1">{p.body}</p>
              <div className="text-[11px] text-gray-400 mt-3 pt-3 border-t border-gray-100">{p.target}</div>
            </Card>
          ))}
        </div>
      </section>

      {/* Flow */}
      <section className="space-y-3">
        <SectionHeader
          icon={ArrowRight}
          title="How it will work when it's done"
          sub="A spreadsheet handed to Sage, not a form."
        />
        <Card className="p-4 sm:p-5">
          <ol className="space-y-3">
            {FLOW.map((step, i) => (
              <li key={step.title} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <div className="h-8 w-8 shrink-0 rounded-lg bg-gray-50 text-gray-500 flex items-center justify-center ring-1 ring-inset ring-gray-100">
                    <step.icon size={15} />
                  </div>
                  {i < FLOW.length - 1 && <div className="w-px flex-1 bg-gray-200 my-1" />}
                </div>
                <div className="pb-1">
                  <span className="text-sm font-medium text-gray-900">{step.title}</span>
                  <p className="text-xs text-gray-600 mt-0.5 leading-relaxed">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </section>

      {/* Rules */}
      <section className="space-y-3">
        <SectionHeader
          icon={Hash}
          title="The rules in short"
          sub="Draft. Read from the parts already in Fishbowl."
        />
        <Card className="p-4 sm:p-5 space-y-4">
          <p className="text-sm text-gray-700 leading-relaxed">
            Part number = <Mono>TTT-KK-FF</Mono>: product type, kind, fragrance. For example{" "}
            <Mono>123-00-06</Mono> is Sassy Mini Hand Creme, finished good, Hot Mess. The fragrance
            code depends on the line (<Mono>01</Mono> is Eucalyptus for Natural Inspirations and
            Bougie Babe for Sassy), so the line is picked first.
          </p>
          <div className="overflow-x-auto rounded-xl border border-gray-200">
            <table className="w-full text-xs">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  {["Middle digits", "Kind", "Fishbowl part type", "Location group", "Product", "UPC"].map((h) => (
                    <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-gray-700">
                {KINDS.map((k) => (
                  <tr key={k.code}>
                    <td className="px-3 py-2 font-mono whitespace-nowrap">{k.code}</td>
                    <td className="px-3 py-2">{k.kind}</td>
                    <td className="px-3 py-2">{k.type}</td>
                    <td className="px-3 py-2">{k.where}</td>
                    <td className="px-3 py-2">{k.product}</td>
                    <td className="px-3 py-2">{k.upc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-gray-500 leading-relaxed">
            The full sheet, with every product-type and fragrance code, is{" "}
            <Mono>docs/new-product-setup-rules.md</Mono> in the code repository.
          </p>
        </Card>
      </section>

      {/* Decisions */}
      <section className="space-y-3">
        <SectionHeader
          icon={HelpCircle}
          title="Decisions needed from Blake and Julie"
          sub="Phase 1 is done when these are answered."
        />
        <Card className="p-4 sm:p-5">
          <ol className="space-y-2.5">
            {DECISIONS.map((d, i) => (
              <li key={i} className="flex gap-3 text-sm text-gray-700 leading-relaxed">
                <span className="h-5 w-5 shrink-0 rounded-full bg-gray-100 text-gray-600 text-[11px] font-semibold flex items-center justify-center mt-0.5">
                  {i + 1}
                </span>
                <span>{d}</span>
              </li>
            ))}
          </ol>
        </Card>
      </section>

      {/* Findings */}
      <section className="space-y-3">
        <SectionHeader
          icon={AlertTriangle}
          title="Found while reading Fishbowl"
          sub="Not fixed yet. Read on Dec 5, 2026."
        />
        <Card className="p-4 bg-amber-50/50 border-amber-200">
          <div className="text-sm text-gray-800 leading-relaxed">
            <strong>UPC numbers may be running low.</strong> Every UPC is under{" "}
            <Mono>81614101</Mono>, which looks like a GS1 prefix that holds 1,000 numbers. The
            highest one used is 922. Fishbowl cannot say how many GS1 has handed out, so check the
            remaining count in GS1 Data Hub before Phase 4.
          </div>
        </Card>
        <Card className="p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-gray-900">Hand-keying mistakes on live products</h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Of 243 active finished goods: 6 have no active Product, 28 have a Product with no UPC,
            and 133 have a SKU that is blank or differs from the part number.
          </p>
          <ul className="mt-3 divide-y divide-gray-100">
            {MISTAKES.map((m) => (
              <li key={m.part} className="py-2 flex flex-col sm:flex-row sm:gap-4">
                <span className="font-mono text-xs text-gray-800 sm:w-64 shrink-0">{m.part}</span>
                <span className="text-xs text-gray-600">{m.problem}</span>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <p className="text-[11px] text-gray-400 pt-2 border-t border-gray-100">
        Last updated 2026-12-05. Rules and findings come from a read-only pull of Fishbowl&apos;s
        parts and products. Nothing in Fishbowl or GS1 was changed.
      </p>
    </div>
  );
}
