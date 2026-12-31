import { supabase } from "@/lib/supabaseClient";

export async function projectsApi<T>(query="",body?:object):Promise<T>{
  const {data:{session}}=await supabase.auth.getSession();
  if(!session)throw new Error("Sign in to FMG again.");
  const response=await fetch("/api/projects"+query,{
    method:body?"POST":"GET",cache:"no-store",
    headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},
    body:body?JSON.stringify(body):undefined,
  });
  const json=await response.json().catch(()=>null);
  if(!response.ok||!json)throw new Error(json?.error||"Projects is unavailable. Try again.");
  return json as T;
}
export const problem=(e:unknown)=>e instanceof Error?e.message:"Please try again.";
