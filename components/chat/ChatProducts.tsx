"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Package, Search } from "lucide-react";
import { useUser } from "@/components/UserContext";
import { canOpenPath } from "@/components/navConfig";
import { cardPattern, matchProducts, productPath, productUrl, type ChatProduct } from "@/lib/chatActions";
import { chatFetch } from "./TeamChatProvider";
import { Body, field, secondary } from "./ui";

type Catalog = { allowed:boolean; products:ChatProduct[] | null; failed:boolean; load:() => void };
const Context = createContext<Catalog>({allowed:false,products:null,failed:false,load:()=>{}});
export const useCatalog = () => useContext(Context);

// Share a single on-demand catalog read between the picker and all cards.
// ChatPage re-keys this provider on account changes.
export function ChatCatalog({children}:{children: ReactNode}) {
  const {profile} = useUser();
  const allowed = canOpenPath(profile?.access || null,"/products");
  const [products,setProducts] = useState<ChatProduct[] | null>(null);
  const [failed,setFailed] = useState(false);
  const pending = useRef(false);
  const load = useCallback(() => {
    if (pending.current || products || !allowed) return;
    pending.current = true;
    void chatFetch<{products:ChatProduct[]}>("/api/chat/products")
      .then(data => { setProducts(data.products); setFailed(false); })
      .catch(() => setFailed(true)).finally(() => { pending.current=false; });
  },[allowed,products]);
  return <Context.Provider value={{allowed,products:allowed ? products : null,failed,load}}>{children}</Context.Provider>;
}

function Details({p}:{p:ChatProduct}) {
  return <>
    <Package size={17} className="mt-0.5 shrink-0 text-brand-500"/>
    <span className="min-w-0 flex-1 text-left text-sm">
      <strong className="block break-words font-semibold text-brand-900">{p.name}</strong>
      <span className="block text-xs leading-5 text-ink-muted">{[p.part,p.brand,p.size].filter(Boolean).join(" · ")}</span>
      {p.description && <span className="mt-0.5 line-clamp-2 text-xs leading-5 text-ink-secondary">{p.description}</span>}
    </span>
  </>;
}

export function ProductPicker({initial,choose,project=false}:{initial:string; choose:(p:ChatProduct) => void;project?:boolean}) {
  const {products,load,failed} = useCatalog();
  const [search,setSearch] = useState(initial);
  useEffect(load,[load]);
  const matches = products ? matchProducts(products,search) : [];
  return <div className="space-y-3">
    <div className="relative">
      <Search size={16} className="absolute left-3 top-3.5 text-ink-muted" />
      <input autoFocus type="search" className={field+" pl-9"} value={search}
        onChange={e=>setSearch(e.target.value)} aria-label="Search catalog" placeholder="SKU, name, scent or description" />
    </div>
    <p className="text-xs text-ink-muted">{project?"Select a product to load its details and reference photos.":"Select a product to add a link to your draft. Review it before sending."}</p>
    {failed ? <button className={secondary} onClick={load}>Retry catalog</button>
      : !products ? <p role="status">Loading products…</p>
      : !matches.length ? <p role="status" className="py-4 text-sm">No matching products. Try another name or SKU.</p>
      : <div className="max-h-[49dvh] divide-y divide-line overflow-y-auto">
        {matches.map(p => <button key={p.part} onClick={()=>choose(p)}
          className="flex w-full items-start gap-3 rounded-lg px-2 py-3 hover:bg-brand-50">
          <Details p={p} />
        </button>)}
      </div>}
  </div>;
}

// Only whole, canonical FMG links resolving to a known SKU become cards.
// Unknown references or lack of product access leave the original text intact.
export function ProductMessage({text,preview=false}:{text:string;preview?:boolean}) {
  const {products,allowed,load} = useCatalog();
  const matches = allowed ? Array.from(text.matchAll(cardPattern)) : [];
  const hasLinks = matches.length > 0;
  useEffect(() => { if (hasLinks) load(); },[hasLinks,load]);
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const match of matches) {
    const p = products?.find(item => productUrl(item.part) === match[0]);
    if (!p) continue;
    const before = text.slice(offset,match.index).trimEnd();
    if (!preview && before) parts.push(<Body key={"text"+offset} text={before}/>);
    parts.push(<a key={match.index} href={productPath(p.part)} target="_blank" rel="noreferrer"
      className="my-1 flex max-w-xl items-start gap-2 rounded-xl border border-line bg-brand-50 p-3 hover:border-brand-400">
      <Details p={p}/><ArrowUpRight size={16} className="shrink-0 text-brand-600"/>
    </a>);
    offset = match.index + match[0].length;
  }
  if (!preview && text.slice(offset).trim()) parts.push(<Body key="end" text={text.slice(offset).trimStart()}/>);
  return preview && parts.length ? <div className="max-h-28 overflow-y-auto">{parts}</div> : <>{parts}</>;
}
