import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const brand = searchParams.get("brand"); // "NI" | "Sassy" | null
  const today = new Date().toISOString().slice(0, 10);

  // --- Upcoming content: next 7 days ---
  let contentQuery = supabase
    .from("marketing_content")
    .select("id, publish_date, platform, content_type, description, status")
    .gte("publish_date", today)
    .lte(
      "publish_date",
      new Date(Date.now() + 7 * 864e5)
        .toISOString()
        .slice(0, 10)
    )
    .order("publish_date", { ascending: true });

  if (brand === "NI" || brand === "Sassy") {
    contentQuery = contentQuery.eq("brand", brand);
  }

  const { data: upcomingContent } = await contentQuery;

  return NextResponse.json({
    upcomingContent: upcomingContent ?? [],
  });
}
