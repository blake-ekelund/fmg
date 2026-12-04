import { createClient } from "@supabase/supabase-js";
import { currentActor } from "@/lib/actorContext";

/**
 * The service-role client for server code. Each call carries the signed-in
 * person behind the request (when an auth guard has identified one) in an
 * "x-fmg-actor" header, so the activity log can say who made a change. See
 * lib/actorContext.ts.
 */
export const supabaseServer = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {
    global: {
      fetch: (input, init) => {
        const actor = currentActor();
        if (!actor) return fetch(input, init);
        const headers = new Headers(init?.headers);
        headers.set("x-fmg-actor", actor);
        return fetch(input, { ...init, headers });
      },
    },
  },
);
