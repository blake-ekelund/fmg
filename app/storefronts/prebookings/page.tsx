import { redirect } from "next/navigation";

// Prebookings are rows on Orders now (lib/prebookOrders.ts). Keep this path
// as a redirect so old links and bookmarks still land on them.
export default function PrebookingsRedirect() {
  redirect("/storefronts/purchases?source=prebook");
}
