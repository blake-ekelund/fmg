import { redirect } from "next/navigation";

/* The Variance Report page was replaced by the "Variance report" Excel
   download on the Inventory page. Old links and bookmarks land there. */
export default function VarianceRoute() {
  redirect("/inventory");
}
