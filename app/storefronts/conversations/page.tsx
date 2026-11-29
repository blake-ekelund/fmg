import { redirect } from "next/navigation";

// Customer Service moved out of Storefronts to /customer-service. Keep this
// path as a redirect so old links (bell items, bookmarks, ?open= deep links)
// still land on the right conversation.
export default async function ConversationsRedirect({
  searchParams,
}: {
  searchParams: Promise<{ open?: string | string[] }>;
}) {
  const { open } = await searchParams;
  const id = Array.isArray(open) ? open[0] : open;
  redirect(
    id && /^[0-9a-f-]{36}$/i.test(id) ? `/customer-service?open=${id}` : "/customer-service",
  );
}
