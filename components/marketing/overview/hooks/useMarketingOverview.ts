// /marketing/hooks/useMarketingOverview.ts
"use client";

import { useEffect, useState } from "react";
import { useBrand } from "@/components/BrandContext";

type ContentItem = {
  id: string;
  publish_date: string;
  platform: string;
  content_type: string;
  description: string;
  status: string;
};

export function useMarketingOverview() {
  const { brand } = useBrand();
  const [result, setResult] = useState<{brand: typeof brand; items: ContentItem[]}>();

  useEffect(() => {
    const controller = new AbortController();
    const params = brand !== "all" ? `?brand=${brand}` : "";
    fetch(`/api/marketing/overview${params}`, {signal: controller.signal})
      .then((r) => r.json())
      .then((json) => {
        if (!controller.signal.aborted) setResult({brand, items: json.upcomingContent ?? []});
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({brand, items: []});
      });
    return () => controller.abort();
  }, [brand]);

  return {
    upcomingContent: result?.brand === brand ? result.items : [],
    loading: result?.brand !== brand,
  };
}
