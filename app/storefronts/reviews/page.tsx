import { Suspense } from "react";
import ReviewsPage from "@/components/storefronts/reviews/ReviewsPage";

export default function ReviewsRoute() {
  // ReviewsPage reads ?view= with useSearchParams, which needs a Suspense boundary.
  return (
    <Suspense>
      <ReviewsPage />
    </Suspense>
  );
}
