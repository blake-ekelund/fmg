/**
 * Who may change the catalog: Products, Bundles, Inventory and Discounts, and
 * the Image Library beyond adding new images.
 *
 * Customer care (the `operations` role, Karen) looks these up to answer
 * customers but never changes them. In the Image Library she can add new
 * images, and edit or delete only the ones she uploaded herself.
 *
 * Enforced three times, which must agree: the pages (view-only UI), the API
 * routes (requireCatalogEditor in lib/email/server-auth.ts) and the database
 * (auth_can_edit_catalog(), migration 20261203000000). Sage's tools follow the
 * same rule.
 *
 * No server-only imports: the browser uses it too.
 */
export const CATALOG_READ_ONLY_ROLES = ["operations"] as const;

export function canEditCatalog(access: string | null | undefined): boolean {
  return !!access && !(CATALOG_READ_ONLY_ROLES as readonly string[]).includes(access);
}

/** What a view-only person is told when they try to change something. */
export const CATALOG_READ_ONLY_MESSAGE =
  "You can view this but not change it. Ask Blake or Brooke if something needs updating.";
