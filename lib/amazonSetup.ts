import { amazonMissingEnv } from "@/lib/amazonSpApi";

// Safe for owner-facing status. Never include values or ask for them in chat.
const labels: Record<string, string> = {
  AMAZON_SP_CLIENT_ID: "Login with Amazon client ID",
  AMAZON_SP_CLIENT_SECRET: "client secret",
  AMAZON_SP_REFRESH_TOKEN: "refresh token",
  AMAZON_SELLER_ID: "seller ID",
};

export function amazonSetup() {
  const missing = amazonMissingEnv().map(key => labels[key] ?? "additional app setting");
  const configured = missing.length === 0;
  const detail = configured
    ? "Listing credentials are saved. Amazon access is unverified."
    : "Missing settings include " + new Intl.ListFormat("en-US").format(missing) +
      ". Add these in FMG’s secure hosting settings. Keep credentials out of Brain and chat.";
  return { configured, detail };
}
