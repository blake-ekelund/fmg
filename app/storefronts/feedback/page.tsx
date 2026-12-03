import { redirect } from "next/navigation";

// Feedback & Testimonials merged into Reviews (Store feedback view). Keep this
// path as a redirect so old links (bell items, What's new, bookmarks) land.
export default function FeedbackRedirect() {
  redirect("/storefronts/reviews?view=store");
}
