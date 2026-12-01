import BundleEditor from "@/components/storefronts/bundles/BundleEditor";

export default async function BundleEditorRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Keyed: another scent starts fresh, with nothing carried over from this one.
  return <BundleEditor key={id} id={id} />;
}
