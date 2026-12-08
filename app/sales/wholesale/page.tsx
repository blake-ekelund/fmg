import { redirect } from "next/navigation";

/** The Wholesale page is now a switch on Sales Analysis; old links and bookmarks land there. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    if (typeof v === "string" && k !== "channel") p.set(k, v);
  }
  p.set("channel", "wholesale");
  redirect(`/sales?${p.toString()}`);
}
