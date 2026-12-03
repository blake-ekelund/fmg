import { redirect } from "next/navigation";

// Prebookings moved into Orders (Prebookings view). Keep this path as a
// redirect so old links and bookmarks still land.
export default function PrebookingsRedirect() {
  redirect("/storefronts/purchases?view=prebookings");
}
