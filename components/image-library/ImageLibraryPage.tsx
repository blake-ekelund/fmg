"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image as ImageIcon,
  Upload,
  Loader2,
  Search,
  Copy,
  Check,
  Globe,
  FolderPlus,
  Folder,
  ChevronRight,
  ArrowLeft,
  Trash2,
  X,
  Package,
  Inbox,
  FolderInput,
  Merge,
  Sparkles,
} from "lucide-react";
import { canGenerate } from "@/lib/images/higgsfield";
import HiggsfieldStudio from "./HiggsfieldStudio";
import Link from "next/link";
import { askForUploadBatch, endUploadBatch, uploadToFolder } from "@/lib/images/client";
import { listImages, lastImageListing, createFolder, deleteFolder, deleteImages, mergeImages, refileImages, trackUnsplashUse } from "./api";
import ImageDetailModal from "./ImageDetailModal";
import MergeModal from "./MergeModal";
import MoveToFolderDrawer, { type MoveTarget } from "./MoveToFolderDrawer";
import { useUser } from "@/components/UserContext";
import ViewOnlyBadge, { useCanEditCatalog } from "@/components/ViewOnlyBadge";
import PageMeta from "@/components/PageMeta";
import {useSageSearch} from "@/components/sage/liveApp";
import { displayName, fileName } from "./format";
import type { LibraryFolder, LibraryImage, ShareScope } from "./types";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import { setMany, useShiftSelect } from "@/lib/useShiftSelect";

/** Filter choices: who can see an image, and what it is still missing. */
const SCOPE_OPTIONS: { value: ShareScope; label: string }[] = [
  { value: "third_party", label: "Shared with reps" },
  { value: "internal", label: "Internal only" },
];
type Missing = "alt" | "title" | "description";
const MISSING_OPTIONS: { value: Missing; label: string }[] = [
  { value: "alt", label: "No alt text" },
  { value: "title", label: "No title" },
  { value: "description", label: "No description" },
];
const isMissing = (i: LibraryImage, m: Missing) =>
  !(m === "alt" ? i.altText : m === "title" ? i.title : i.description)?.trim();


/** Where library uploads land when no folder is open (an inbox; see the API). */
const DEFAULT_FOLDER = "library-uploads";
/** Old uploads at the bucket root — viewable, but nothing can be filed into it. */
const ROOT = "root";
/** Must match MAX_FOLDER_DEPTH in /api/email/images. */
const MAX_FOLDER_DEPTH = 3;
/** Read-only folders of photos from our Unsplash collections (see the API). */
const UNSPLASH_FOLDER = "~unsplash";

/** dataTransfer type for library images being dragged onto a folder. */
const DRAG_TYPE = "application/x-fmg-library-images";
/** Images rendered per batch — a brand folder holds hundreds of product photos. */
const BATCH = 60;

/** "sassy-holiday-2026" → "Sassy Holiday 2026" (fallback until the server names it). */
function titleCase(slug: string): string {
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function parentOf(id: string): string | null {
  const i = id.lastIndexOf("/");
  return i === -1 ? null : id.slice(0, i);
}

function depthOf(id: string): number {
  return id.split("/").length;
}

/** Is `id` the folder `f` itself or anywhere inside it? */
function within(id: string, f: string): boolean {
  return id === f || id.startsWith(`${f}/`);
}

/** Every folder an image shows in: its home, plus (product photos) collection + category. */
function placesOf(img: LibraryImage): string[] {
  return img.alsoIn?.length ? [img.folder, ...img.alsoIn] : [img.folder];
}

/** Does the image show anywhere inside folder `f`? */
function inFolder(img: LibraryImage, f: string): boolean {
  return placesOf(img).some((p) => within(p, f));
}

/** Library folders accept uploads / filing; product folders and "root" don't. */
function writable(f: LibraryFolder | undefined): boolean {
  return !!f && !f.readOnly && !f.id.startsWith("~") && f.id !== ROOT;
}


/** Is this drag carrying library images (vs. files from the desktop)? */
function isImageDrag(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer.types).includes(DRAG_TYPE);
}
function isFileDrag(e: React.DragEvent): boolean {
  return !isImageDrag(e) && Array.from(e.dataTransfer.types).includes("Files");
}

/**
 * Pick mode: the same library, embedded in the email / blog editors' image
 * picker. Clicking an image uses it; uploads go to the editor's inbox (or the
 * open folder) and the first one is used straight away. Filing tools (select,
 * drag-to-move, the detail editor) stay on the Image Library page.
 */
/** "Only images big enough for X" — sizes come from the images as they load. */
export type SizeFilter = {
  fits: (width: number, height: number) => boolean;
  /** "a 9-post grid" */
  label: string;
  /** Unsplash photos are loaded at most this wide; their size check uses the same cap. */
  unsplashMaxWidth?: number;
};

export type PickOptions = {
  onPick: (url: string) => void;
  sizeFilter?: SizeFilter;
  /** Inbox uploads land in when no writable folder is open. */
  inbox: string;
  /** Replaces the email resize-and-upload (the blog keeps full resolution). */
  uploader?: (file: File, folder: string) => Promise<{ url: string } | { error: string }>;
};

export default function ImageLibraryPage({ pick }: { pick?: PickOptions } = {}) {
  // View-only roles (customer care, lib/catalogAccess.ts) add images, and edit
  // or delete only the ones they added; folders and product photos are off limits.
  const canEdit = useCanEditCatalog();
  const { profile } = useUser();
  const canChange = (i: LibraryImage) =>
    i.source === "library" && (canEdit || (!!profile?.id && i.uploadedBy === profile.id));
  /** What Select can tick: your library images, and (for catalog editors) product photos, which can only be merged. */
  const canPick = (i: LibraryImage) => canChange(i) || (canEdit && i.source === "product");
  const picking = !!pick;
  // The pickers have their own Unsplash tab (it credits the photographer
  // and records the use), so picking leaves the Unsplash folders out.
  const forView = useCallback(
    (res: { images: LibraryImage[]; folders: LibraryFolder[] }) => ({
      images: picking ? res.images.filter((i) => i.source !== "unsplash") : res.images,
      folders: picking ? res.folders.filter((f) => !f.id.startsWith(UNSPLASH_FOLDER)) : res.folders,
    }),
    [picking],
  );
  // What was listed last time in this tab shows at once; load() then refreshes it.
  const [images, setImages] = useState<LibraryImage[]>(() => {
    const last = lastImageListing();
    return last ? forView(last).images : [];
  });
  // Pick mode with a size filter: each image's real size, read as its thumbnail loads.
  const [dims, setDims] = useState<Record<string, [number, number]>>({});
  const [showSmall, setShowSmall] = useState(false);
  const sizeFilter = pick?.sizeFilter;
  const [folderList, setFolderList] = useState<LibraryFolder[]>(() => {
    const last = lastImageListing();
    return last ? forView(last).folders : [];
  });
  const [loading, setLoading] = useState(() => !lastImageListing());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [query, setQuery] = useState("");
  const sage=useSageSearch("Image Library",query,setQuery);
  /** null = library home (top-level folders + every library image). */
  const [folder, setFolder] = useState<string | null>(null);
  // Each filter holds every choice ticked; none ticked means all.
  const [scope, setScope] = useState<ShareScope[]>([]);
  const [missing, setMissing] = useState<Missing[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [selected, setSelected] = useState<LibraryImage | null>(null);
  const [studio, setStudio] = useState(false);
  const [visible, setVisible] = useState(BATCH);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [mergeOpen, setMergeOpen] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Folder currently under the cursor during a drag. */
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  /** Paths being dragged (null when no image drag is in progress). */
  const [dragging, setDragging] = useState<string[] | null>(null);
  /** Desktop files hovering over the page → show the upload overlay. */
  const [fileHover, setFileHover] = useState(false);
  const fileDragDepth = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = forView(await listImages());
      setImages(res.images);
      setFolderList(res.folders);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load images.");
    } finally {
      setLoading(false);
    }
  }, [forView]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // ── Folder tree ──────────────────────────────────────────────────────────
  const folderMap = useMemo(() => new Map(folderList.map((f) => [f.id, f])), [folderList]);

  const nameOf = useCallback(
    (id: string) => folderMap.get(id)?.name ?? titleCase(id.split("/").pop() ?? id),
    [folderMap],
  );

  /** "Sassy holiday › Ads" — for pickers where the whole path matters. */
  const pathName = useCallback(
    (id: string) => {
      const parts: string[] = [];
      for (let p: string | null = id; p; p = parentOf(p)) parts.unshift(nameOf(p));
      return parts.join(" › ");
    },
    [nameOf],
  );

  const childrenOf = useCallback(
    (parent: string | null) =>
      folderList
        .filter((f) => parentOf(f.id) === parent)
        // Upload inboxes first, then library folders, then product folders.
        .sort(
          (a, b) =>
            Number(b.kind === "inbox") - Number(a.kind === "inbox") ||
            Number(a.readOnly) - Number(b.readOnly) ||
            (a.order ?? 0) - (b.order ?? 0) ||
            a.name.localeCompare(b.name),
        ),
    [folderList],
  );

  // Count + thumbnails include everything nested below a folder. An image that
  // shows in several places (product photos) counts once per folder.
  const folderStats = useMemo(() => {
    const stats = new Map<string, { count: number; thumbs: LibraryImage[] }>();
    for (const f of folderList) stats.set(f.id, { count: 0, thumbs: [] });
    for (const i of images) {
      const reached = new Set<string>();
      for (const place of placesOf(i)) {
        for (let p: string | null = place; p; p = parentOf(p)) reached.add(p);
      }
      for (const p of reached) {
        const s = stats.get(p) ?? { count: 0, thumbs: [] };
        s.count++;
        if (s.thumbs.length < 4) s.thumbs.push(i);
        stats.set(p, s);
      }
    }
    return stats;
  }, [images, folderList]);

  const current = folder ? folderMap.get(folder) : undefined;
  const canWriteHere = canEdit && writable(current);
  // Product and Collections (fragrance) folders are read-only but take uploads:
  // the photo is linked to that product, or shared with every product of the scent.
  const acceptsHere = !!current?.accepts;
  const canUploadHere = writable(current) || (canEdit && acceptsHere);
  // Inboxes are a to-be-filed pile, not somewhere to build a tree.
  const canNestHere =
    canWriteHere && !!folder && current?.kind !== "inbox" && depthOf(folder) < MAX_FOLDER_DEPTH;
  // New folders go inside the open folder when it can hold one, else top level.
  const newFolderParent = canNestHere ? folder : null;
  // Uploads go into the open folder when it can take them.
  const uploadTarget = canUploadHere && folder ? folder : pick?.inbox ?? DEFAULT_FOLDER;

  /* Folders the Move drawer offers: writable library folders in tree order
     (parents before children), never upload inboxes — those are a pile to
     file FROM, not into. */
  const moveTargets = useMemo<MoveTarget[]>(
    () =>
      folderList
        .filter((f) => writable(f) && f.kind !== "inbox")
        .map((f) => ({
          id: f.id,
          name: nameOf(f.id),
          path: pathName(f.id),
          depth: depthOf(f.id) - 1,
          count: folderStats.get(f.id)?.count ?? 0,
          thumb: folderStats.get(f.id)?.thumbs[0]?.thumb ?? folderStats.get(f.id)?.thumbs[0]?.url ?? null,
        }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    [folderList, nameOf, pathName, folderStats],
  );

  /** Make a top-level folder from the Move drawer; returns its id (null on failure). */
  async function createFolderForMove(name: string): Promise<string | null> {
    setError(null);
    try {
      const created = await createFolder(name, null);
      setFolderList((prev) =>
        prev.some((f) => f.id === created) ? prev : [...prev, { id: created, name: name.trim(), readOnly: false }],
      );
      return created;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create folder.");
      return null;
    }
  }

  const fileableFolders = useMemo(
    () =>
      folderList
        .filter(writable)
        .map((f) => f.id)
        .sort((a, b) => pathName(a).localeCompare(pathName(b))),
    [folderList, pathName],
  );

  // ── Actions ──────────────────────────────────────────────────────────────
  async function handleUpload(files: FileList | File[] | null, target = uploadTarget) {
    const list = Array.from(files ?? []).filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) {
      if (files && Array.from(files).length > 0) setError("Only image files can be uploaded.");
      return;
    }
    // One prompt for every photo chosen: name, folder, who can use it, description, alt text.
    if (!(await askForUploadBatch(list, { kind: "folder", folder: target }))) return;
    setUploading(true);
    setError(null);
    let lastError: string | null = null;
    let firstUrl: string | null = null;
    let ok = 0;
    let reused = 0;
    let shared: { fragrance: string; products: number } | null = null;
    const toProducts = target.startsWith("~");
    for (const file of list) {
      // Product / fragrance folders always take the full-size shared path;
      // library folders use the editor's uploader (email resize) when picking.
      const res =
        pick?.uploader && !toProducts ? await pick.uploader(file, target) : await uploadToFolder(file, target);
      if ("error" in res) lastError = res.error;
      else {
        ok++;
        firstUrl ??= res.url;
        const r = res as { deduped?: boolean; sharedWith?: { fragrance: string; products: number } };
        if (r.deduped) reused++;
        if (r.sharedWith) shared = r.sharedWith;
      }
    }
    endUploadBatch();
    setUploading(false);
    // Picking: an upload is a choice — use it right away.
    if (pick && firstUrl) {
      pick.onPick(firstUrl);
      return;
    }
    if (lastError) setError(lastError);
    if (ok) {
      // No folder named here: the prompt lets each photo go to a different one.
      const parts = [`Uploaded ${ok} image${ok === 1 ? "" : "s"}.`];
      if (shared) parts.push(`Now on all ${shared.products} ${shared.fragrance} product${shared.products === 1 ? "" : "s"}.`);
      if (reused) parts.push(`${reused} ${reused === 1 ? "was" : "were"} already in the library, so no copy was made.`);
      setNotice(parts.join(" "));
    }
    await load();
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      const unsplash = images.find((i) => i.url === url && i.downloadLocation);
      if (unsplash?.downloadLocation) void trackUnsplashUse(unsplash.downloadLocation);
      setCopied(url);
      setTimeout(() => setCopied((c) => (c === url ? null : c)), 1500);
    } catch {
      setError("Couldn't copy to clipboard.");
    }
  }

  async function handleCreateFolder() {
    if (!newFolderName.trim()) return;
    setFolderBusy(true);
    setError(null);
    try {
      const created = await createFolder(newFolderName, newFolderParent);
      setFolderList((prev) =>
        prev.some((f) => f.id === created)
          ? prev
          : [...prev, { id: created, name: newFolderName.trim(), readOnly: false }],
      );
      setNewFolderName("");
      setNewFolderOpen(false);
      setNotice(`Created ${pathName(created)} — drag photos onto it to file them.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create folder.");
    } finally {
      setFolderBusy(false);
    }
  }

  async function handleDeleteFolder(f: string) {
    setFolderBusy(true);
    setError(null);
    try {
      await deleteFolder(f);
      setFolderList((prev) => prev.filter((x) => x.id !== f));
      setFolder(parentOf(f));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete folder.");
    } finally {
      setFolderBusy(false);
    }
  }

  function openFolder(id: string | null) {
    setFolder(id);
    // Start each folder at the top (the page, or the picker's scroll area).
    rootRef.current?.scrollIntoView({ block: "start" });
    setQuery("");
    setNewFolderOpen(false);
  }

  // Shift + click does the same to every library image showing between the
  // last one clicked and this one.
  const { noteClick, rangeFor } = useShiftSelect();
  function togglePick(path: string, showing: LibraryImage[]) {
    const paths = rangeFor(path, showing.filter(canPick).map((i) => i.path));
    setPicked((prev) => setMany(prev, paths, !prev.has(path)));
  }

  function stopSelecting() {
    setSelecting(false);
    setPicked(new Set());
    setMoveOpen(false);
    setConfirmDelete(false);
  }

  /** Fold the selected look-alikes into the one chosen to keep. */
  async function mergeSelected(keep: string) {
    const drop = Array.from(picked).filter((p) => p !== keep);
    setMerging(true);
    setMergeError(null);
    try {
      const r = await mergeImages(keep, drop);
      const parts = [`Merged ${r.merged + 1} photos into 1.`];
      if (r.products) parts.push(`${r.products} product${r.products === 1 ? " now shows" : "s now show"} the kept photo.`);
      if (r.content) parts.push(`${r.content} page${r.content === 1 ? "" : "s"}, post${r.content === 1 ? "" : "s"} or email${r.content === 1 ? "" : "s"} now use${r.content === 1 ? "s" : ""} the kept photo.`);
      if (r.skipped.length) parts.push(`${r.skipped.length} couldn't be merged and ${r.skipped.length === 1 ? "is" : "are"} still here.`);
      setMergeOpen(false);
      stopSelecting();
      setNotice(parts.join(" "));
      await load();
    } catch (e) {
      setMergeError(e instanceof Error ? e.message : "The photos couldn't be merged. Please try again.");
    } finally {
      setMerging(false);
    }
  }

  /** Permanently delete the selected library images (storage + metadata). */
  async function deleteSelected() {
    const paths = Array.from(picked).filter((p) => images.some((i) => i.path === p && i.source === "library"));
    if (paths.length === 0) return;
    setDeleting(true);
    setError(null);
    try {
      const n = await deleteImages(paths);
      const gone = new Set(paths);
      setImages((prev) => prev.filter((i) => !gone.has(i.path)));
      setNotice(`Deleted ${n} photo${n === 1 ? "" : "s"}.`);
      stopSelecting();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete images.");
      // Something may have been removed before the failure — re-read the truth.
      await load();
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  /** Re-file images under a folder. A label change only — URLs never move. */
  async function moveImages(paths: string[], target: string) {
    const toMove = paths.filter((p) => {
      const img = images.find((i) => i.path === p);
      return img && img.source === "library" && img.folder !== target;
    });
    if (toMove.length === 0) return;
    setMoving(true);
    setError(null);
    try {
      await refileImages(toMove, target);
      const moved = new Set(toMove);
      setImages((prev) => prev.map((i) => (moved.has(i.path) ? { ...i, folder: target } : i)));
      setNotice(
        `Moved ${toMove.length} image${toMove.length === 1 ? "" : "s"} to ${pathName(target)}. Links are unchanged.`,
      );
      stopSelecting();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't move images.");
    } finally {
      setMoving(false);
    }
  }

  // ── Drag and drop ─────────────────────────────────────────────────────────
  function onImageDragStart(e: React.DragEvent, img: LibraryImage) {
    // Dragging a selected image carries the whole selection.
    const paths = picked.has(img.path) ? Array.from(picked) : [img.path];
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(paths));
    e.dataTransfer.effectAllowed = "move";
    if (paths.length > 1) {
      const ghost = document.createElement("div");
      ghost.textContent = `Move ${paths.length} images`;
      ghost.style.cssText =
        "position:absolute;top:-1000px;padding:6px 12px;border-radius:9999px;background:#7c3aed;color:#fff;font:600 12px system-ui";
      document.body.appendChild(ghost);
      e.dataTransfer.setDragImage(ghost, 0, 0);
      setTimeout(() => ghost.remove(), 0);
    }
    setDragging(paths);
  }

  /** Drop handlers for a writable folder (tile or breadcrumb). */
  function folderDropProps(target: string) {
    if (!writable(folderMap.get(target))) return {};
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!isImageDrag(e) && !isFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = isImageDrag(e) ? "move" : "copy";
        if (dropTarget !== target) setDropTarget(target);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropTarget((t) => (t === target ? null : t));
        }
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setDropTarget(null);
        setFileHover(false);
        fileDragDepth.current = 0;
        const raw = e.dataTransfer.getData(DRAG_TYPE);
        if (raw) {
          try {
            void moveImages(JSON.parse(raw) as string[], target);
          } catch {
            /* malformed payload — ignore */
          }
        } else if (e.dataTransfer.files.length) {
          void handleUpload(e.dataTransfer.files, target);
        }
      },
    };
  }

  // Desktop files dropped anywhere else on the page upload to the open folder.
  const pageDropProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!isFileDrag(e)) return;
      fileDragDepth.current++;
      setFileHover(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!isFileDrag(e)) return;
      fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
      if (fileDragDepth.current === 0) setFileHover(false);
    },
    onDragOver: (e: React.DragEvent) => {
      if (isFileDrag(e)) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      fileDragDepth.current = 0;
      setFileHover(false);
      void handleUpload(e.dataTransfer.files);
    },
  };

  // ── What's on screen ─────────────────────────────────────────────────────
  const searching = query.trim() !== "";
  const subfolders = searching ? [] : childrenOf(folder);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return images.filter((i) => {
      if(sage.matches?.some(m=>m.url))return sage.matches.some(m=>m.url===i.url);
      if (q) {
        // Search reaches everything inside the open folder (or the whole library).
        if (folder && !inFolder(i, folder)) return false;
        const places = placesOf(i).map(pathName).join(" ");
        const hay = `${fileName(i.path)} ${i.title ?? ""} ${i.altText ?? ""} ${places}`.toLowerCase();
        if (!hay.includes(q)) return false;
      } else if (folder) {
        // A folder shows everything inside it, subfolders included.
        if (!inFolder(i, folder)) return false;
      } else if (i.source !== "library") {
        // Home lists library images; product photos live in their folders.
        return false;
      }
      if (scope.length && !scope.includes(i.shareScope)) return false;
      if (missing.length && !missing.some((m) => isMissing(i, m))) return false;
      return true;
    });
  }, [images, query, folder, scope, missing, pathName,sage.matches]);

  // Start each folder / search / filter back at the first batch.
  useEffect(() => setVisible(BATCH), [folder, query, scope, missing]);

  const pickable = filtered.filter(canPick);
  /** Delete and Move to folder act on library images only; product photos are managed on their product. */
  const libPicked = images.filter((i) => picked.has(i.path) && i.source === "library").length;
  const tooSmall = (i: LibraryImage) => {
    const d = dims[i.url];
    return !!(sizeFilter && d && !sizeFilter.fits(d[0], d[1]));
  };
  const sized = sizeFilter && !showSmall ? filtered.filter((i) => !tooSmall(i)) : filtered;
  const hiddenSmall = filtered.length - sized.length;
  const shown = sized.slice(0, visible);
  /** Previous / next for the image pop-up: the list as filtered and sorted on screen, including rows not scrolled to yet. */
  const stepFrom = (img: LibraryImage) => {
    const i = sized.findIndex((x) => x.path === img.path);
    if (i < 0) return {};
    return {
      onPrev: i > 0 ? () => setSelected(sized[i - 1]) : undefined,
      onNext: i < sized.length - 1 ? () => setSelected(sized[i + 1]) : undefined,
      position: `${(i + 1).toLocaleString()} of ${sized.length.toLocaleString()}`,
    };
  };
  const folderTotal = folder ? folderStats.get(folder)?.count ?? 0 : images.length;
  const folderEmpty = !!folder && folderTotal === 0 && childrenOf(folder).length === 0;
  const crumbs: string[] = [];
  for (let p = folder; p; p = parentOf(p)) crumbs.unshift(p);


  function renderTile(f: LibraryFolder) {
    const stats = folderStats.get(f.id) ?? { count: 0, thumbs: [] };
    const hot = dropTarget === f.id;
    const droppable = writable(f);
    const isProduct = f.id.startsWith("~");
    const isInbox = f.kind === "inbox";
    const cover = stats.thumbs[0];
    const Icon = isProduct ? Package : isInbox ? Inbox : Folder;
    return (
      <button
        key={f.id}
        onClick={() => openFolder(f.id)}
        {...folderDropProps(f.id)}
        className={`group flex flex-col overflow-hidden rounded-2xl border border-white/90 bg-white/75 text-left shadow-sm ring-1 ring-brand-900/5 transition hover:bg-white hover:shadow-md ${
          dragging && !droppable ? "opacity-40" : ""
        }`}
      >
        <div
          className={`relative aspect-[4/3] w-full overflow-hidden bg-gray-50 transition ${
            hot
              ? "ring-4 ring-inset ring-violet-500"
              : dragging && droppable
                ? "ring-2 ring-inset ring-violet-300"
                : ""
          }`}
        >
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cover.thumb ?? cover.url}
              alt=""
              draggable={false}
              loading="lazy"
              decoding="async"
              onError={(e) => {
                if (e.currentTarget.src !== cover.url) e.currentTarget.src = cover.url;
              }}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <Icon size={28} className="text-gray-300" />
            </div>
          )}
          {hot && (
            <div className="absolute inset-0 flex items-center justify-center bg-violet-600/20">
              <span className="rounded-full bg-violet-600 px-4 py-1.5 text-sm font-semibold text-white shadow">
                {dragging ? "Move here" : "Upload here"}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-start gap-2 px-3 pt-2.5">
          <Icon size={14} className={isInbox ? "mt-0.5 shrink-0 text-violet-500" : "mt-0.5 shrink-0 text-gray-400"} />
          <span className="line-clamp-1 text-sm font-medium leading-snug text-gray-900" title={f.name}>
            {f.name}
          </span>
        </div>
        <span className="px-3 pb-2.5 pl-[34px] text-xs text-gray-500">
          {stats.count} {stats.count === 1 ? "image" : "images"}
        </span>
      </button>
    );
  }

  return (
    <div
      ref={rootRef}
      className={pick ? "relative px-6 py-5" : "relative w-full p-6 md:px-8"}
      {...pageDropProps}
      onDragEnd={() => {
        setDragging(null);
        setDropTarget(null);
      }}
    >
      {/* Desktop-file drop overlay */}
      {fileHover && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-white/70 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-violet-500 bg-white px-12 py-10 text-center shadow-xl">
            <Upload size={32} className="mx-auto mb-3 text-violet-600" />
            <div className="text-lg font-semibold text-gray-900">Drop to upload</div>
            <div className="mt-1 text-base text-gray-500">into {pathName(uploadTarget)}</div>
          </div>
        </div>
      )}

      {/* Dragging hint */}
      {dragging && (
        <div className="pointer-events-none fixed bottom-8 left-1/2 z-40 -translate-x-1/2 rounded-full bg-gray-900 px-5 py-2.5 text-sm font-medium text-white shadow-lg">
          Drop on a folder to move {dragging.length === 1 ? "it" : `${dragging.length} images`}
        </div>
      )}

      {!pick && !sage.active && (
        <PageMeta
          title="Image Library"
          description="Brand photos, logos, and graphics used across emails and the blog, in folders."
        />
      )}

      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        {folder ? (
          // Breadcrumb — every writable level above is a drop target.
          <nav className="flex min-w-0 flex-wrap items-center gap-1">
            <button
              onClick={() => openFolder(parentOf(folder))}
              className="mr-1 rounded-lg p-1.5 text-ink-muted hover:bg-white/80 hover:text-ink"
              aria-label="Back"
            >
              <ArrowLeft size={16} />
            </button>
            <button
              onClick={() => openFolder(null)}
              className="rounded-md px-1.5 py-1 text-sm text-gray-500 hover:text-gray-900"
            >
              Image Library
            </button>
            {crumbs.map((c, idx) => {
              const last = idx === crumbs.length - 1;
              const hot = dropTarget === c;
              return (
                <span key={c} className="inline-flex min-w-0 items-center gap-1">
                  <ChevronRight size={14} className="shrink-0 text-gray-300" />
                  <button
                    onClick={() => openFolder(c)}
                    {...(last ? {} : folderDropProps(c))}
                    className={`truncate rounded-md px-1.5 py-1 text-sm ${
                      hot
                        ? "bg-violet-100 text-violet-800 ring-2 ring-violet-500"
                        : last
                          ? "font-semibold text-gray-900"
                          : "text-gray-500 hover:text-gray-900"
                    }`}
                  >
                    {nameOf(c)}
                  </button>
                </span>
              );
            })}
          </nav>
        ) : pick ? (
          <h1 className="text-lg font-semibold text-gray-900">Image Library</h1>
        ) : null}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!pick && canEdit && canGenerate(profile?.access) && (
            <>
            <Link href="/marketing/ai-images" className="glass-btn">AI Images</Link>
            <button type="button" className="glass-btn" onClick={() => setStudio(true)}>
              <Sparkles size={15} className="text-violet-600" /> Higgsfield
            </button>
            </>
          )}
          {!pick && !canEdit ? <ViewOnlyBadge note="Add only: you can change your own uploads" /> : null}
          {canEdit && (!folder || canNestHere) && (
            <button
              onClick={() => setNewFolderOpen((o) => !o)}
              className="glass-btn"
            >
              <FolderPlus size={15} className="icon-folder" />
              New folder
            </button>
          )}
          {(!folder || canUploadHere) && (
            <button
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              title={`Uploads go into ${pathName(uploadTarget)}`}
              className="glass-btn glass-btn-primary"
            >
              {uploading ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
              {uploading ? "Uploading…" : "Upload"}
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUpload(e.target.files);
            e.target.value = "";
          }}
        />
      </header>

      {current?.readOnly && current.id.startsWith(UNSPLASH_FOLDER) ? (
        <p className="mt-2 max-w-3xl text-sm text-gray-500">
          Photos from your Unsplash collections, shown straight from Unsplash — add or remove them there and they
          update here within about 10 minutes. Unsplash+ (paid) photos never come through Unsplash&apos;s API:
          download those on unsplash.com and upload them to a library folder. To use one of these in an email,
          blog post or page, pick it from the image picker&apos;s Unsplash tab so the photographer is credited.
        </p>
      ) : current?.accepts === "product" ? (
        <p className="mt-2 text-sm text-gray-500">
          Photos you upload here go on this product (and its storefront page). Edit or reorder them on the product&apos;s page.
        </p>
      ) : current?.accepts === "fragrance" ? (
        <p className="mt-2 text-sm text-gray-500">
          Photos you upload here are shared with every {current.name} product: one file, shown on each product page.
        </p>
      ) : current?.id === "~unlinked" ? (
        <p className="mt-2 text-sm text-gray-500">
          Product photos that were taken off their products. They&apos;re kept here until you delete them; open one to
          see whether a page or email still uses it.
        </p>
      ) : current?.readOnly && current.id.startsWith("~") ? (
        <p className="mt-2 text-sm text-gray-500">
          Product photos are edited on each product&apos;s page. Open a product or a collection folder to add photos.
          To delete a photo for good, open it here.
        </p>
      ) : null}

      {/* New folder */}
      {newFolderOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleCreateFolder();
          }}
          className="glass-card mt-4 flex flex-wrap items-center gap-2.5 p-3"
        >
          <input
            autoFocus
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setNewFolderOpen(false)}
            placeholder={newFolderParent ? `New folder in ${nameOf(newFolderParent)}` : "Folder name"}
            maxLength={60}
            className="glass-input min-w-[240px] flex-1 px-3 placeholder:text-ink-subtle"
          />
          <button
            type="submit"
            disabled={folderBusy || !newFolderName.trim()}
            className="glass-btn glass-btn-primary"
          >
            {folderBusy && <Loader2 size={16} className="animate-spin" />}
            Create
          </button>
          <button
            type="button"
            onClick={() => setNewFolderOpen(false)}
            className="glass-btn"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Messages */}
      {notice && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Check size={15} className="shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {/* Folders */}
      {!loading && subfolders.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">Folders</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {subfolders.map(renderTile)}
          </div>
        </section>
      )}

      {/* Images */}
      <section className="mt-8">
        <div className="mb-3 flex flex-wrap items-center gap-2.5">
          <h2 className="mr-auto text-xs font-semibold uppercase tracking-wider text-gray-500">
            {searching ? "Search results" : subfolders.length > 0 ? "All images" : "Images"}
            {!loading && filtered.length > 0 && (
              <span className="ml-2 rounded-full bg-gray-100 px-1.5 py-px text-[11px] font-semibold normal-case tracking-normal text-gray-500 tabular-nums">{filtered.length}</span>
            )}
          </h2>

          <div className="relative w-full sm:w-64">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
            <input
              type="search"
              data-sage-search={sage.active||undefined} data-sage-ready={sage.active && sage.ready && !loading && !error}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search images"
              aria-label="Search images"
              className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
            />
          </div>

          <MultiSelectFilter
            selected={scope}
            onChange={(v) => setScope(SCOPE_OPTIONS.map((o) => o.value).filter((k) => v.includes(k)))}
            options={SCOPE_OPTIONS}
            placeholder="Any sharing"
            searchPlaceholder="Type who can see it…"
            noun="sharing"
            title="Who the image is shared with"
          />
          <MultiSelectFilter
            selected={missing}
            onChange={(v) => setMissing(MISSING_OPTIONS.map((o) => o.value).filter((k) => v.includes(k)))}
            options={MISSING_OPTIONS}
            placeholder="Any details"
            searchPlaceholder="Type what's missing…"
            noun="missing"
            title="Show images that are missing alt text, a title or a description"
          />
          {scope.length + missing.length > 0 || query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setScope([]);
                setMissing([]);
              }}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
            >
              <X size={12} /> Clear filters
            </button>
          ) : null}

          {!pick && pickable.length > 0 && !selecting && (
            <button onClick={() => setSelecting(true)} className="glass-btn">
              Select
            </button>
          )}
        </div>

        {/* Selection bar */}
        {selecting && (
          <div className="sticky top-20 z-30 mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg md:top-16">
            <span className="font-medium tabular-nums">
              {picked.size === 0 ? "Tap images to select" : `${picked.size} selected`}
            </span>
            <button
              onClick={() =>
                setPicked((prev) =>
                  pickable.every((i) => prev.has(i.path))
                    ? new Set()
                    : new Set(pickable.map((i) => i.path)),
                )
              }
              className="rounded-lg px-2.5 py-1 text-gray-300 hover:bg-white/10 hover:text-white"
            >
              {pickable.every((i) => picked.has(i.path)) ? "Clear" : "Select all"}
            </button>
            {confirmDelete ? (
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <span className="text-sm text-gray-200">
                  Delete {libPicked} photo{libPicked === 1 ? "" : "s"} for good? Emails or blog posts using {libPicked === 1 ? "it" : "them"} will show a broken image.
                </span>
                <button
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                  className="rounded-lg px-3 py-1.5 font-medium text-gray-200 hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void deleteSelected()}
                  disabled={deleting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {deleting && <Loader2 size={16} className="animate-spin" />}
                  Delete {libPicked}
                </button>
              </div>
            ) : (
            <div className="ml-auto flex items-center gap-2">
              <button
                onClick={() => setConfirmDelete(true)}
                disabled={libPicked === 0 || moving}
                title={picked.size > 0 && libPicked === 0 ? "Product photos are taken off on the product's page" : undefined}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium text-red-300 hover:bg-white/10 hover:text-red-200 disabled:opacity-40"
              >
                <Trash2 size={16} />
                Delete
              </button>
              {canEdit ? (
                <button
                  onClick={() => {
                    setMergeError(null);
                    setMergeOpen(true);
                  }}
                  disabled={moving || picked.size < 2}
                  title={picked.size < 2 ? "Select two or more photos that are the same picture" : "Keep one of these and use it everywhere the others are used"}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium text-gray-100 hover:bg-white/10 disabled:opacity-40"
                >
                  <Merge size={16} />
                  Merge duplicates
                </button>
              ) : null}
              <button
                onClick={() => setMoveOpen(true)}
                disabled={moving || libPicked === 0}
                title={picked.size > 0 && libPicked === 0 ? "Product photos stay in their product's folder" : undefined}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 font-medium text-gray-900 hover:bg-gray-100 disabled:opacity-40"
              >
                <FolderInput size={16} />
                Move to folder
              </button>
              <button
                onClick={stopSelecting}
                className="rounded-full p-2 text-gray-300 hover:bg-white/10 hover:text-white"
                aria-label="Done selecting"
              >
                <X size={18} />
              </button>
            </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="aspect-square animate-pulse rounded-xl bg-gray-100" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="glass-card flex flex-col items-center justify-center py-14 text-center">
            <ImageIcon size={24} className="mb-3 text-gray-300" />
            <p className="text-sm font-medium text-gray-800">
              {searching ? "Nothing found" : folder ? "No images here yet" : "No images yet"}
            </p>
            <p className="mt-1 max-w-sm text-sm text-gray-400">
              {searching
                ? "Try a different word."
                : canWriteHere || !folder
                  ? "Drag photos from your computer onto this page, or use Upload."
                  : ""}
            </p>
          </div>
        ) : (
          <>
          {sizeFilter && (
            <p className="mb-3 text-xs text-gray-500">
              {showSmall ? "Showing every image — ones too small are marked." : `Showing images big enough for ${sizeFilter.label}.`}
              {(hiddenSmall > 0 || showSmall) && (
                <>
                  {" "}
                  {!showSmall && `${hiddenSmall} smaller ${hiddenSmall === 1 ? "one is" : "ones are"} hidden. `}
                  <button onClick={() => setShowSmall((v) => !v)} className="font-medium text-gray-800 underline-offset-2 hover:underline">
                    {showSmall ? "Hide small ones" : "Show them anyway"}
                  </button>
                </>
              )}
            </p>
          )}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {shown.map((img) => {
              const isLibrary = img.source === "library";
              const isPicked = selecting && picked.has(img.path);
              const isDragging = dragging?.includes(img.path) ?? false;
              return (
                <div key={img.path} className={`group overflow-hidden rounded-2xl border bg-white/75 shadow-sm transition hover:bg-white hover:shadow-md ${isPicked ? "border-violet-500 ring-2 ring-violet-400/50" : "border-white/90 ring-1 ring-brand-900/5"} ${isDragging ? "opacity-30" : ""}`}>
                  <button
                    draggable={isLibrary && !pick && canChange(img)}
                    onDragStart={isLibrary && !pick && canChange(img) ? (e) => onImageDragStart(e, img) : undefined}
                    onClick={(e) => {
                      if (pick) pick.onPick(img.url);
                      else if (selecting && canPick(img)) {
                        noteClick(e);
                        togglePick(img.path, shown);
                      } else setSelected(img);
                    }}
                    className={`relative block aspect-square w-full overflow-hidden bg-gray-50 transition ${
                      isLibrary && !pick ? "cursor-grab active:cursor-grabbing" : ""
                    } ${
                      isPicked
                        ? "ring-4 ring-inset ring-violet-500"
                        : ""
                    } ${selecting && !canPick(img) ? "opacity-40" : ""}`}
                    aria-label={displayName(img)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={sizeFilter && img.source !== "unsplash" ? img.url : (img.thumb ?? img.url)}
                      alt={img.altText ?? fileName(img.path)}
                      draggable={false}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        if (e.currentTarget.src !== img.url) e.currentTarget.src = img.url;
                      }}
                      className="h-full w-full object-contain p-2"
                      onLoad={
                        sizeFilter
                          ? (e) => {
                              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                              setDims((d) => (d[img.url] ? d : { ...d, [img.url]: [w, h] }));
                            }
                          : undefined
                      }
                    />

                    {sizeFilter && tooSmall(img) && (
                      <span className="absolute left-2.5 top-2.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 shadow-sm">
                        Too small
                      </span>
                    )}

                    {selecting && canPick(img) && (
                      <span
                        className={`absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                          isPicked ? "border-violet-600 bg-violet-600 text-white" : "border-white bg-black/20"
                        }`}
                      >
                        {isPicked && <Check size={16} strokeWidth={3} />}
                      </span>
                    )}

                    {isLibrary && img.shareScope === "third_party" && !selecting && (
                      <span
                        className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-xs font-medium text-emerald-700 shadow-sm"
                        title="Reps can see and use this image"
                      >
                        <Globe size={12} /> Reps
                      </span>
                    )}

                    {pick && (
                      <span className="absolute bottom-2.5 right-2.5 rounded-full bg-violet-600 px-3 py-1.5 text-sm font-medium text-white opacity-0 shadow-sm transition group-hover:opacity-100">
                        Use image
                      </span>
                    )}

                    {!selecting && !pick && (
                      <span
                        role="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.stopPropagation();
                          void copyUrl(img.url);
                        }}
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-sm font-medium text-gray-800 opacity-0 shadow-sm transition hover:bg-white group-hover:opacity-100"
                      >
                        {copied === img.url ? (
                          <>
                            <Check size={14} className="text-emerald-600" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy size={14} /> Copy link
                          </>
                        )}
                      </span>
                    )}
                  </button>
                  <div
                    className="truncate border-t border-gray-100 px-3 pt-2 text-sm font-medium text-gray-800 [&:last-child]:pb-2.5"
                    title={displayName(img)}
                  >
                    {displayName(img)}
                  </div>
                  {/* Say where it lives when that isn't the open folder (product titles already do). */}
                  {isLibrary && (searching || img.folder !== folder) && (
                    <div className="truncate px-3 pb-2.5 text-xs text-gray-500">
                      {searching ? pathName(img.folder) : nameOf(img.folder)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {filtered.length > visible && (
            <div className="mt-6 flex flex-col items-center gap-1.5">
              <button
                onClick={() => setVisible((v) => v + BATCH * 2)}
                className="glass-btn"
              >
                Show more
              </button>
              <span className="text-xs text-gray-500 tabular-nums">
                Showing {visible} of {filtered.length}
              </span>
            </div>
          )}
          </>
        )}
      </section>

      {/* Empty folder housekeeping, out of the way at the bottom */}
      {folderEmpty && canWriteHere && (
        <div className="mt-8 flex justify-center">
          <button
            onClick={() => folder && void handleDeleteFolder(folder)}
            disabled={folderBusy}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 size={14} /> Delete this empty folder
          </button>
        </div>
      )}

      {!pick && (
        <MoveToFolderDrawer
          open={moveOpen}
          onClose={() => setMoveOpen(false)}
          count={libPicked}
          folders={moveTargets}
          currentFolder={folder}
          busy={moving}
          onMove={(id) => void moveImages(Array.from(picked), id)}
          onCreateFolder={createFolderForMove}
          canCreate={canEdit}
        />
      )}

      {mergeOpen && picked.size >= 2 && (
        <MergeModal
          images={images.filter((i) => picked.has(i.path))}
          busy={merging}
          error={mergeError}
          onClose={() => setMergeOpen(false)}
          onMerge={(keep) => void mergeSelected(keep)}
        />
      )}

      {studio && !pick && canEdit && canGenerate(profile?.access) && (
        <HiggsfieldStudio
          images={images}
          picked={picked}
          close={() => setStudio(false)}
        />
      )}

      {selected && (
        <ImageDetailModal
          // A new image is a fresh pop-up: its own fields, usage and confirmations.
          key={selected.path}
          image={selected}
          {...stepFrom(selected)}
          readOnly={!canEdit && !canChange(selected)}
          folders={fileableFolders.map((id) => ({ id, label: pathName(id) }))}
          currentFolderLabel={pathName(selected.folder)}
          onClose={() => setSelected(null)}
          onSaved={(updated) => {
            setImages((prev) => prev.map((i) => (i.path === updated.path ? updated : i)));
            setSelected(updated);
          }}
          onDeleted={(path) => {
            setImages((prev) => prev.filter((i) => i.path !== path));
            setSelected(null);
          }}
          onReplaced={() => {
            // The new file has a new path, so read the list again.
            setSelected(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
