import type { NavSection } from "@/components/navConfig";

// Hints are only matched against destinations already visible in the menu.
const hints: Record<string, string> = {
  "/projects": "tasks launches campaigns work board timeline approvals deliverables dependencies",
  "/studio": "creative design Sage email social post AI images Higgsfield blog website approvals review",
  "/chat": "team messages boards online direct groups customer service support tickets",
  "/brain": "Sage company brands voice strategy skills examples integrations connections service status",
  "/marketing/ai-images": "Higgsfield generate photography studio pictures",
  "/marketing/assets": "pictures photos media assets",
  "/products": "SKU listings MarketTime Faire copy details",
  "/marketing/social": "Instagram Facebook posts calendar",
  "/marketing/plan": "campaign calendar strategy",
  "/templates": "campaign newsletter design",
  "/sales-hub": "brand training talking points",
  "/storefronts/website": "site pages content editor",
  "/storefronts/purchases": "abandoned carts prebooks",
  "/storefronts/order-flow": "flowchart live orders needs attention work queue order to cash automation manual shipping payment Fishbowl Point B wholesale D2C Faire MarketTime Amazon FBA Stripe Sassy Natural Inspirations redek.io",
};

export function appDirectory(sections: NavSection[], filter = "", query = "") {
  const words = query.trim().toLowerCase().split(/\s+/);
  return sections.map(section => {
    const label = section.label || "Workspace";
    const items = section.items.filter(item => {
      if (item.href === "/apps" || (filter && filter !== label)) return false;
      const text = [label, item.label, hints[item.href]].join(" ").toLowerCase();
      return words.every(word => text.includes(word));
    });
    return { label, items };
  }).filter(section => section.items.length);
}
