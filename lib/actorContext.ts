import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Who is behind the request being handled, so the activity log can name them.
 *
 * Server routes write with the service-role key, which tells the database
 * nothing about the person. The auth guards (lib/email/server-auth.ts) note the
 * signed-in person here, and lib/supabaseServer.ts sends them along on every
 * call as an "x-fmg-actor" header, which the database's recorder reads
 * (migration 20261204110000_activity_log.sql).
 *
 * How it carries: openActor() must run in the route handler's own call, before
 * anything is awaited, so the holder it plants is visible to the rest of that
 * request. The guards call it first thing; they fill the holder in once they
 * know who it is. Requests never see each other's holder.
 */

type Holder = { id: string | null };

const storage = new AsyncLocalStorage<Holder>();

/** Start (or rejoin) this request's holder. Call before the first await. */
export function openActor(): Holder {
  const current = storage.getStore();
  if (current) return current;
  const holder: Holder = { id: null };
  storage.enterWith(holder);
  return holder;
}

/** The signed-in person behind this request, if a guard has identified one. */
export function currentActor(): string | null {
  return storage.getStore()?.id ?? null;
}

/** Run a piece of work as nobody (background work started from a request). */
export function withoutActor<T>(fn: () => T): T {
  return storage.run({ id: null }, fn);
}
