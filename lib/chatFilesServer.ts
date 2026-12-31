import { supabaseServer as db } from "@/lib/supabaseServer";
import { uuid } from "./chat";
import { bucket, folder, maxFiles, normalizedFile, type ChatFile, type Scope } from "./chatFiles";

// Only accept objects uploaded to this actor's folder for this one send.
// Ignore client MIME and confirm actual stored metadata before linking a file.
export async function verifiedFiles(input:unknown, scope:Scope, actor:string, request:unknown):Promise<ChatFile[]|null> {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length>maxFiles || !uuid(request)) return null;
  const files:ChatFile[] = [];
  const prefix=folder(scope,actor,request);
  for (const entry of input) {
    const file=normalizedFile(entry,prefix);
    if (!file || files.some(f=>f.path===file.path)) return null;
    files.push(file);
  }
  const checks = await Promise.all(files.map(async f=>{
    const {data,error}=await db.storage.from(bucket).info(f.path);
    const mime=data?.contentType || data?.metadata?.mimetype;
    return !error && (data?.size ?? data?.metadata?.size)===f.size && mime?.split(";")[0]===f.type;
  }));
  return checks.every(Boolean) ? files : null;
}
