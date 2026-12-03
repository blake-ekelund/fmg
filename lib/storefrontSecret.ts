/** True when the request carries the stores' shared Bearer secret
 *  (STOREFRONT_NOTIFY_SECRET, the same one the ops relay and Fishbowl ping use). */
export function isStorefrontRequest(request: Request): boolean {
  const secret = process.env.STOREFRONT_NOTIFY_SECRET;
  const authz = request.headers.get("authorization") ?? "";
  return !!secret && authz === `Bearer ${secret}`;
}
