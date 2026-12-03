"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import PageMeta from "@/components/PageMeta";
import ProductReviewsView, { type ProductReview } from "./ProductReviewsView";
import StoreFeedbackView, { type Feedback } from "./StoreFeedbackView";
import { ErrorBar, ViewSwitch, authHeader, type ReviewsView } from "./shared";

/**
 * /storefronts/reviews — everything customers tell us, in one place:
 *   • Product reviews  (product_reviews, from each store's /review page)
 *   • Store feedback   (storefront_feedback, the in-cart survey; testimonials
 *                       are the entries the shopper agreed to share)
 * The old /storefronts/feedback route redirects here with ?view=store.
 * Both lists load up front so the switcher can show what's waiting and
 * switching is instant.
 */
export default function ReviewsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: ReviewsView = params.get("view") === "store" ? "store" : "products";

  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(true);
  const [reviewsNotReady, setReviewsNotReady] = useState(false);

  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [redeemed, setRedeemed] = useState<Record<string, string>>({});
  const [feedbackLoading, setFeedbackLoading] = useState(true);
  const [feedbackNotReady, setFeedbackNotReady] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    try {
      const res = await fetch("/api/product-reviews", { headers: await authHeader() });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Couldn't load product reviews (${res.status}). Refresh to try again.`);
        return;
      }
      setReviews(json.reviews ?? []);
      setReviewsNotReady(Boolean(json.notReady));
    } catch {
      setError("Couldn't load product reviews — check your connection and refresh.");
    } finally {
      setReviewsLoading(false);
    }
  }, []);

  const loadFeedback = useCallback(async () => {
    try {
      const res = await fetch("/api/storefront-feedback", { headers: await authHeader() });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Couldn't load store feedback (${res.status}). Refresh to try again.`);
        return;
      }
      setFeedback(json.feedback ?? []);
      setRedeemed(json.redeemed ?? {});
      setFeedbackNotReady(Boolean(json.notReady));
    } catch {
      setError("Couldn't load store feedback — check your connection and refresh.");
    } finally {
      setFeedbackLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReviews();
    void loadFeedback();
  }, [loadReviews, loadFeedback]);

  function setView(next: ReviewsView) {
    const q = new URLSearchParams(params.toString());
    if (next === "store") q.set("view", "store");
    else q.delete("view");
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const lead = (
    <ViewSwitch
      view={view}
      onChange={setView}
      counts={{
        products: reviews.filter((r) => r.status === "pending").length,
        store: feedback.filter((f) => f.status === "new").length,
      }}
    />
  );

  return (
    <div className="space-y-3 px-4 py-4 md:px-8 md:py-5">
      <PageMeta
        title="Reviews"
        description="Product reviews and store feedback from shoppers — approve reviews before they go public, fix what they flag."
      />

      {error ? <ErrorBar message={error} onDismiss={() => setError(null)} /> : null}

      {view === "products" ? (
        <ProductReviewsView
          rows={reviews}
          setRows={setReviews}
          loading={reviewsLoading}
          notReady={reviewsNotReady}
          onError={setError}
          lead={lead}
        />
      ) : (
        <StoreFeedbackView
          rows={feedback}
          setRows={setFeedback}
          redeemed={redeemed}
          loading={feedbackLoading}
          notReady={feedbackNotReady}
          onError={setError}
          lead={lead}
        />
      )}
    </div>
  );
}
