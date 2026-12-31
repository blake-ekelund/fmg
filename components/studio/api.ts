import { supabase } from "@/lib/supabaseClient";
import { StudioError } from "@/lib/studio/design";

export async function studio<T>(query = "", body?: object, endpoint: "/api/studio" | "/api/images/ai-library" = "/api/studio"): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new StudioError("Sign in to FMG again.", 401);
  const response = await fetch(endpoint + query, {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: { Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json();
  if (!response.ok) throw new StudioError(json.error || "Try again.", response.status);
  return json as T;
}
export const message = (e: unknown) => e instanceof Error ? e.message : "Studio could not complete this request.";
