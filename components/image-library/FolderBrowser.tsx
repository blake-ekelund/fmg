"use client";

import { useMemo, useState } from "react";
import { Check, ChevronRight, Folder, Search } from "lucide-react";
import type { LibraryFolder } from "./types";

/**
 * Pick a folder by browsing, the way you would look for one:
 *
 *   Folders › brand (Natural Inspirations / Sassy) › Products or Marketing › the folder
 *
 * Products are the library's product folders (a photo put in one goes on that
 * product's page; one put in a fragrance folder goes on every product of that
 * fragrance). Marketing is the brand's library folders. Folders that belong
 * to neither brand sit under "Both brands".
 */

type Node = {
  key: string;
  name: string;
  /** Set when a photo can be put here. */
  folderId?: string;
  hint?: string;
  /** The folder's real name, when the node is shown under another (a brand's one folder shown as "Marketing"). */
  ownName?: string;
  children: Node[];
};

const BRANDS: { key: string; name: string; products: string; match: RegExp }[] = [
  { key: "ni", name: "Natural Inspirations", products: "~products-ni", match: /(^|[^a-z])(ni|natural[-_ ]?inspirations|exseed)([^a-z]|$)/i },
  { key: "sassy", name: "Sassy", products: "~products-sassy", match: /sassy/i },
];

const byName = (a: Node, z: Node) => a.name.localeCompare(z.name);

/** The folders below `rootId` as a tree; `pick` says which can take a photo. */
function subtree(folders: LibraryFolder[], rootId: string, pick: (f: LibraryFolder) => boolean, hint?: (f: LibraryFolder) => string | undefined): Node[] {
  const kids = folders.filter((f) => f.id.startsWith(`${rootId}/`) && !f.id.slice(rootId.length + 1).includes("/"));
  return kids
    .sort((a, z) => (a.order ?? 99) - (z.order ?? 99) || a.name.localeCompare(z.name))
    .map((f) => ({ key: f.id, name: f.name, folderId: pick(f) ? f.id : undefined, hint: hint?.(f), children: subtree(folders, f.id, pick, hint) }))
    .filter((n) => n.folderId || n.children.length);
}

function buildTree(folders: LibraryFolder[], withProducts: boolean): Node[] {
  const library = folders.filter((f) => !f.readOnly && !f.id.startsWith("~") && f.id !== "root");
  const ids = new Set(library.map((f) => f.id));
  const tops = library.filter((f) => !f.id.includes("/") || !ids.has(f.id.slice(0, f.id.lastIndexOf("/"))));
  // A folder two levels down whose parent isn't a folder itself still needs a home: treat it as a top folder.
  const libNode = (f: LibraryFolder): Node => ({ key: f.id, name: f.name, folderId: f.id, children: subtree(library, f.id, () => true) });
  const brandOf = (f: LibraryFolder) => BRANDS.find((b) => b.match.test(f.id) || b.match.test(f.name))?.key ?? null;

  const out: Node[] = [];
  for (const b of BRANDS) {
    const children: Node[] = [];
    if (withProducts) {
      const products = subtree(
        folders,
        b.products,
        (f) => !!f.accepts,
        (f) => (f.accepts === "product" ? "Goes on this product's page" : f.accepts === "fragrance" ? "Goes on every product of this fragrance" : undefined),
      );
      if (products.length) children.push({ key: `${b.key}:products`, name: "Products", children: products });
    }
    const mine = tops.filter((f) => brandOf(f) === b.key).map(libNode).sort(byName);
    if (mine.length === 1 && mine[0].children.length) children.push({ ...mine[0], key: `${b.key}:marketing`, name: "Marketing", ownName: mine[0].name });
    else if (mine.length) children.push({ key: `${b.key}:marketing`, name: "Marketing", children: mine });
    if (children.length) out.push({ key: b.key, name: b.name, children });
  }
  const shared = tops
    .filter((f) => !brandOf(f))
    .map((f) => ({ ...libNode(f), inbox: f.kind === "inbox" }))
    .sort((a, z) => Number(z.inbox) - Number(a.inbox) || a.name.localeCompare(z.name));
  if (shared.length) out.push({ key: "shared", name: "Both brands", children: shared });
  return out;
}

/** The chain of nodes from the top down to the one holding `folderId`. */
function trail(nodes: Node[], folderId: string): Node[] | null {
  for (const n of nodes) {
    if (n.folderId === folderId) return [n];
    const below = trail(n.children, folderId);
    if (below) return [n, ...below];
  }
  return null;
}

export default function FolderBrowser({
  folders,
  value,
  onChange,
  withProducts,
}: {
  folders: LibraryFolder[];
  value: string | null;
  onChange: (folderId: string) => void;
  /** Catalog editors can also file a photo straight onto a product or fragrance. */
  withProducts: boolean;
}) {
  const tree = useMemo(() => buildTree(folders, withProducts), [folders, withProducts]);
  const chosen = useMemo(() => (value ? trail(tree, value) : null), [tree, value]);
  // Start where the current folder lives.
  const [open, setOpen] = useState<string[] | null>(null);
  const [find, setFind] = useState("");
  const openKeys = open ?? (chosen ? chosen.slice(0, -1).map((n) => n.key) : []);

  const path: Node[] = [];
  let level = tree;
  for (const key of openKeys) {
    const next = level.find((n) => n.key === key);
    if (!next) break;
    path.push(next);
    level = next.children;
  }
  const here = path[path.length - 1];
  const go = (keys: string[]) => {
    setOpen(keys);
    setFind("");
  };
  const q = find.trim().toLowerCase();
  const rows = q ? level.filter((n) => n.name.toLowerCase().includes(q)) : level;

  return (
    <div className="overflow-hidden rounded-xl border border-gray-300 bg-white">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 border-b border-gray-200 bg-gray-50 px-3 py-2 text-sm">
        <button type="button" onClick={() => go([])} className={path.length ? "text-violet-700 hover:underline" : "font-medium text-gray-900"}>
          Folders
        </button>
        {path.map((n, i) => (
          <span key={n.key} className="flex items-center gap-1">
            <ChevronRight size={14} className="text-gray-400" />
            <button
              type="button"
              onClick={() => go(path.slice(0, i + 1).map((p) => p.key))}
              className={i === path.length - 1 ? "font-medium text-gray-900" : "text-violet-700 hover:underline"}
            >
              {n.name}
            </button>
          </span>
        ))}
      </div>

      {level.length > 10 ? (
        <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-1.5">
          <Search size={15} className="text-gray-400" />
          <input
            type="text"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            placeholder={`Find in ${here?.name ?? "folders"}`}
            aria-label="Find a folder"
            className="w-full bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
          />
        </div>
      ) : null}

      <ul className="max-h-44 overflow-y-auto py-1" role="listbox" aria-label="Folders">
        {here?.folderId ? <Row name={`No subfolder: put it in ${here.ownName ?? here.name}`} picked={value === here.folderId} onPick={() => onChange(here.folderId!)} /> : null}
        {rows.map((n) => (
          <Row
            key={n.key}
            name={n.name}
            hint={n.hint}
            picked={value === n.folderId}
            holdsPick={!!chosen?.some((c) => c.key === n.key) && value !== n.folderId}
            onOpen={n.children.length ? () => go([...path.map((p) => p.key), n.key]) : undefined}
            onPick={n.folderId && !n.children.length ? () => onChange(n.folderId!) : undefined}
          />
        ))}
        {rows.length === 0 ? <li className="px-3 py-2 text-sm text-gray-500">{q ? "No folder by that name here." : "No folders here yet."}</li> : null}
      </ul>

      <div className="border-t border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
        <span className="text-gray-500">Goes in: </span>
        <span className="font-medium text-gray-900">{chosen ? chosen.map((n) => n.name).join(" › ") : "Pick a folder above"}</span>
      </div>
    </div>
  );
}

function Row({ name, hint, picked, holdsPick, onOpen, onPick }: { name: string; hint?: string; picked: boolean; holdsPick?: boolean; onOpen?: () => void; onPick?: () => void }) {
  return (
    <li role="option" aria-selected={picked}>
      <button
        type="button"
        onClick={onOpen ?? onPick}
        className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[15px] hover:bg-violet-50 ${picked ? "bg-violet-50 font-medium text-violet-900" : "text-gray-900"}`}
      >
        <Folder size={16} className={picked || holdsPick ? "shrink-0 text-violet-600" : "shrink-0 text-gray-400"} />
        <span className="min-w-0 flex-1 truncate">
          {name}
          {hint ? <span className="ml-2 text-xs font-normal text-gray-500">{hint}</span> : null}
        </span>
        {picked ? <Check size={16} className="shrink-0 text-violet-600" /> : onOpen ? <ChevronRight size={16} className="shrink-0 text-gray-400" /> : null}
      </button>
    </li>
  );
}
