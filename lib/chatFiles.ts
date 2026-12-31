import { uuid } from "./chat";

export type Scope = { room:string; ticket?:never } | { ticket:string; room?:never };
export type ChatFile = { path:string; name:string; size:number; type:string };
export const bucket = "fmg-chat-files";
export const maxFiles = 5;
export const maxBytes = 50*1024*1024;
const types:Record<string,string> = {
  jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",avif:"image/avif",
  heic:"image/heic",heif:"image/heif",tif:"image/tiff",tiff:"image/tiff",
  mp4:"video/mp4",m4v:"video/mp4",mov:"video/quicktime",webm:"video/webm",
  mp3:"audio/mpeg",m4a:"audio/mp4",wav:"audio/wav",ogg:"audio/ogg",
  pdf:"application/pdf",txt:"text/plain",csv:"text/csv",zip:"application/zip",
  doc:"application/msword",xls:"application/vnd.ms-excel",ppt:"application/vnd.ms-powerpoint",
  docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const accept = Object.keys(types).map(ext=>"."+ext).join(",");
export function fileInfo(name:unknown,size:unknown) {
  if (typeof name!=="string" || name.length>180 || /[\\/\p{Cc}\p{Cf}]/u.test(name) ||
      typeof size!=="number" || !Number.isSafeInteger(size) || size<1 || size>maxBytes) return null;
  const ext = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  if (!ext || !Object.hasOwn(types,ext)) return null;
  return {name,size,ext,type:types[ext]};
}
export const folder = (scope:Scope,actor:string,request:string) =>
  (scope.room ? "rooms/"+scope.room : "tickets/"+scope.ticket)+"/"+actor+"/"+request+"/";
export function normalizedFile(file:Partial<ChatFile>,prefix:string) {
  const info = file && fileInfo(file.name,file.size);
  if (!info || typeof file.path!=="string" || !file.path.startsWith(prefix)) return null;
  const [key,ext,...other] = file.path.slice(prefix.length).split(".");
  if (!uuid(key) || ext!==info.ext || other.length) return null;
  return {path:file.path,name:info.name,type:info.type,size:info.size};
}
export const fileSize = (size:number) => size>=1048576 ? (size/1048576).toFixed(1)+" MB" : Math.ceil(size/1024)+" KB";
export const fileLabel = (n:number) => n===1 ? "Shared a file" : "Shared "+n+" files";
export const emojiChoices = ["👍","👎","❤️","😂","🎉","👀","✅","🙏","🔥","👏","💯","🙌","😊","😮","😢","🤔","🚀","💡","⭐","👋","😆","🤩","💪","👌"];
export type Reaction = {actor:string; emoji:string};
