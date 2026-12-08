"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import CustomersPage from "@/components/customers/CustomersPage";
import type { CustomerViewMode } from "@/components/customers/constants";

/**
 * One Customers page for both audiences. Wholesale or D2C is a switch kept in
 * the address bar (?channel=d2c). Each list is its own CustomersPage (they
 * have different columns, filters and data) and both stay loaded: the switch
 * only changes which one shows, so flipping is instant and each list keeps
 * its filters. The one not asked for loads a few seconds after the first, once
 * the first has had the database to itself.
 */
function Customers() {
  const fromAddress: CustomerViewMode = useSearchParams().get("channel") === "d2c" ? "d2c" : "wholesale";
  const [mode, setMode] = useState<CustomerViewMode>(fromAddress);
  // A link or Back that changes ?channel= while the page is open still switches.
  useEffect(() => setMode(fromAddress), [fromAddress]);
  const [both, setBoth] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setBoth(true), 4000);
    return () => clearTimeout(t);
  }, []);

  const change = (m: CustomerViewMode) => {
    setMode(m);
    setBoth(true);
    // The address follows without a page navigation.
    window.history.replaceState(null, "", m === "d2c" ? "/customers?channel=d2c" : "/customers");
  };

  return (
    <>
      {(["wholesale", "d2c"] as const).map((m) =>
        m === mode || both ? (
          <div key={m} hidden={m !== mode}>
            <CustomersPage viewMode={m} active={m === mode} onModeChange={change} />
          </div>
        ) : null,
      )}
    </>
  );
}

export default function CustomersRoute() {
  return (
    <Suspense>
      <Customers />
    </Suspense>
  );
}
