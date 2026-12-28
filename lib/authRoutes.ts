/** A session can exist before MFA or password renewal is complete. The secure
 * page decides when the user is ready to leave. Reset links also create a
 * session before the person has chosen their new password. */
export function authRouteDecision(pathname: string, signedIn: boolean): "render" | "sign-in" | "home" {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/auth/secure") return signedIn ? "render" : "sign-in";
  if (path === "/auth/reset-password") return "render";
  if (path === "/auth" || path.startsWith("/auth/")) return signedIn ? "home" : "render";
  if (path === "/quarterly-check-in" || path.startsWith("/quarterly-check-in/")) return "render";
  return signedIn ? "render" : "sign-in";
}
