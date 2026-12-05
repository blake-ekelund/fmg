"use client";

import { useParams } from "next/navigation";
import KeyDateDetail from "@/components/key-dates/KeyDateDetail";

/* One key date on its own page; "new" adds one. */
export default function KeyDatePage() {
  const { id } = useParams<{ id: string }>();
  return <KeyDateDetail key={id} id={id} />;
}
