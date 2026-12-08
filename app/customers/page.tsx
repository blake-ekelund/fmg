"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import CustomersPage from "@/components/customers/CustomersPage";

/**
 * One Customers page for both audiences. Wholesale or D2C is a switch kept in
 * the address bar (?channel=d2c). The two lists have different columns,
 * filters and data, so switching starts the list afresh (the key remounts it).
 */
function Customers() {
  const router = useRouter();
  const mode = useSearchParams().get("channel") === "d2c" ? "d2c" : "wholesale";
  return (
    <CustomersPage
      key={mode}
      viewMode={mode}
      onModeChange={(m) => router.replace(m === "d2c" ? "/customers?channel=d2c" : "/customers", { scroll: false })}
    />
  );
}

export default function CustomersRoute() {
  return (
    <Suspense>
      <Customers />
    </Suspense>
  );
}
