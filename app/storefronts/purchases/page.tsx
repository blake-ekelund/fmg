import { Suspense } from "react";
import PurchasesPage from "@/components/storefronts/PurchasesPage";

export default function PurchasesRoute() {
  // PurchasesPage reads ?view= with useSearchParams, which needs a Suspense boundary.
  return (
    <Suspense>
      <PurchasesPage />
    </Suspense>
  );
}
