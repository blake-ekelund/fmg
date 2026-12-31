import Studio from "@/components/studio/Studio";
import { kinds } from "@/lib/studio/design";

export default async function StudioPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ kind?: string; brand?: string }>;
}) {
  const { id } = await params;
  const { kind, brand } = await searchParams;
  return <Studio key={id} id={id} kind={kinds.find(k => k === kind) ?? "email"} brand={brand === "Sassy" ? "Sassy" : "NI"} />;
}
