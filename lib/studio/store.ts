import { supabaseServer as db } from "@/lib/supabaseServer";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { actions, choice, field, nextStage, object, parseDesign, reviewProblem, StudioError,
  type Action, type Card, type Design, type Entry, type RecordView, type Version } from "./design";
import { loadSite, mergeSection } from "./website";
import { isNi } from "./ni";
import { niPreflight, sassyPreflight } from "./niReview";
import { isSassy } from "./sassy";
import { blogPreflight, socialPreflight } from "./blogReview";
import { socialPhotos } from "./social";

export type Actor = { userId: string; role: UserRole; sage: boolean };

export function checkAccess(role?: string | null) {
  if (!canOpenPath(role as UserRole, "/studio")) throw new StudioError("Studio requires marketing, admin or owner access.", 403);
}
export function validId(id: unknown) {
  if (typeof id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new StudioError("Invalid design ID.");
  return id;
}
function failure(error: {code?: string}) {
  if (error.code === "23505") return stale();
  if (error.code === "42P01" || error.code === "PGRST205") return new StudioError("Shared designs need the Studio database update. Your edits are still here.", 503);
  return new StudioError("Could not reach Studio. Try again.", 503);
}
const stale = () => new StudioError("A newer version is available. Review it before making more changes.", 409);
const columns = "id,revision,action,stage,note,actor,sage,at";
const versions = "fmg_studio_versions";

export async function listDesigns() {
  const { data, error } = await db.from("fmg_studio_cards").select("*").order("at", { ascending: false }).limit(500);
  if (error) throw failure(error);
  return (data ?? []) as Card[];
}

export async function readVersion(id: string, revision?: number) {
  let query = db.from(versions).select(columns + ",design,output_id").eq("id", validId(id));
  if (revision !== undefined) query = query.eq("revision", revision);
  const { data, error } = await query.order("revision", { ascending: false }).limit(1).maybeSingle();
  if (error) throw failure(error);
  if (!data) throw new StudioError("Design not found.", 404);
  return data as unknown as Version & { output_id: string };
}

export async function recordView(id: string): Promise<RecordView> {
  const current = await readVersion(id);
  const { data, error } = await db.from(versions).select(columns).eq("id", id)
    .lte("revision", current.revision).order("revision", { ascending: false }).limit(100);
  if (error) throw failure(error);
  return { current, history: (data ?? []) as Entry[] };
}

export async function writeDesign(input: Record<string, unknown>, actor: Actor): Promise<Version> {
  checkAccess(actor.role);
  const action = choice(input.action, Object.keys(actions) as Action[]);
  const note = field(input.note, 1500, "Note").trim();
  const old = input.id === undefined ? null : await readVersion(validId(input.id));
  if (!old && action !== "save") throw new StudioError("Save a draft first.");
  if (old && input.revision !== old.revision) throw stale();
  const stage = nextStage(old?.stage ?? "draft", action, actor.role, actor.sage, note);
  // Review decisions always carry the stored design, never client-supplied content.
  const updates=action==="save"?object(input.design):{};
  const design: Design = old && action !== "save" ? old.design : parseDesign({
    ...old?.design, ...(old?.design.kind === "email" && {emailEngine:old.design.emailEngine ?? "blocks"}), ...updates,
    ...((old?.design.kind??updates.kind)==="social" && !old && updates.socialMode===undefined && {socialMode:"feed"}),
    ...((old?.design.kind??updates.kind)==="blog" && (!old || old.design.article || updates.article!==undefined) &&
      {article:{...old?.design.article,...(updates.article===undefined ? {} : object(updates.article))}}),
  });
  if (old && (design.kind !== old.design.kind || design.brand !== old.design.brand))
    throw new StudioError("Create a separate design for a different brand or format.");
  const id = old?.id ?? crypto.randomUUID();
  if (action === "submit" || action === "approve") {
    const problem = reviewProblem(design);
    if (problem) throw new StudioError(problem);
    if (isNi(design)) await niPreflight(parseDesign(design));
    if (isSassy(design)) await sassyPreflight(parseDesign(design));
    if (design.article) await blogPreflight(parseDesign(design));
    if (design.socialMode){
      if(action==="approve" && socialPhotos(design).length && input.labelsChecked!==true)
        throw new StudioError("Confirm the photo origins, crop and label spelling on this version.");
      await socialPreflight(parseDesign(design));
    }
    if (design.kind === "website") mergeSection(design, await loadSite(design.brand, design.page), id);
  }
  const { data: person } = await db.from("profiles").select("first_name").eq("id", actor.userId).maybeSingle();
  const row = {
    id, revision: (old?.revision ?? 0) + 1, design, action, stage, note,
    actor_id: actor.userId, actor: person?.first_name || "FMG staff", sage: actor.sage,
  };
  const { data, error } = await db.from(versions).insert(row).select(columns + ",design").single();
  if (error || !data) throw failure(error ?? {});
  return data as unknown as Version;
}
