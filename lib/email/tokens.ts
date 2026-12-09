import { supabaseServer } from "@/lib/supabaseServer";
import { decryptToken, encryptToken } from "./crypto";
import { refreshAccessToken } from "./microsoft";

export type AccountForSend = {
  id: string;
  user_id: string;
  email: string;
  display_name: string | null;
};

/**
 * Resolve a portal user to a usable Graph access token.
 *
 * Looks up their user_email_accounts row, decrypts the refresh token, mints a
 * fresh access token via the Microsoft token endpoint, and returns both the
 * access token and the account row.
 *
 * If the refresh fails, marks the account as `needs_reconnect` with the error
 * stored on the row, then throws. A refresh that works puts the row back to
 * `connected`, so the stored status always says whether sending works.
 *
 * The messages thrown here are shown to the person as they are, so each says
 * what to do next.
 */
export async function getAccessTokenForUser(
  userId: string,
): Promise<{ accessToken: string; account: AccountForSend }> {
  const { data, error } = await supabaseServer
    .from("user_email_accounts")
    .select("id, user_id, email, display_name, refresh_token_encrypted, status")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new Error(`Could not load email account: ${error.message}`);
  if (!data) throw new Error("Your Outlook isn't connected yet. Open Settings → Email connection and click Connect Outlook, then try again.");
  if (data.status === "disconnected") {
    throw new Error("Your Outlook is disconnected. Open Settings → Email connection and click Connect Outlook, then try again.");
  }
  if (!data.refresh_token_encrypted) {
    throw new Error("Your Outlook connection didn't finish saving. Open Settings → Email connection and click Reconnect, then try again.");
  }

  let refreshToken: string;
  try {
    refreshToken = decryptToken(data.refresh_token_encrypted);
  } catch (e) {
    console.error("[email/tokens] could not decrypt refresh token (key rotated?)", e);
    await supabaseServer
      .from("user_email_accounts")
      .update({ status: "needs_reconnect", last_error: "Saved connection can no longer be read" })
      .eq("id", data.id);
    throw new Error("Your saved Outlook connection can no longer be read. Open Settings → Email connection and click Reconnect, then try again.");
  }

  let tokens;
  try {
    tokens = await refreshAccessToken(refreshToken);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Mark the account so the UI can prompt the user to reconnect.
    await supabaseServer
      .from("user_email_accounts")
      .update({ status: "needs_reconnect", last_error: msg })
      .eq("id", data.id);
    throw new Error(
      `Microsoft no longer accepts your Outlook connection. Open Settings → Email connection and click Reconnect, then try again. (Microsoft said: ${msg.slice(0, 300)})`,
    );
  }

  // MS sometimes rotates the refresh token. If a new one came back, store it.
  if (tokens.refresh_token && tokens.refresh_token !== refreshToken) {
    await supabaseServer
      .from("user_email_accounts")
      .update({
        refresh_token_encrypted: encryptToken(tokens.refresh_token),
        last_synced_at: new Date().toISOString(),
        last_error: null,
        status: "connected",
      })
      .eq("id", data.id);
  } else {
    await supabaseServer
      .from("user_email_accounts")
      .update({ last_synced_at: new Date().toISOString(), last_error: null, status: "connected" })
      .eq("id", data.id);
  }

  return {
    accessToken: tokens.access_token,
    account: {
      id: data.id,
      user_id: data.user_id,
      email: data.email,
      display_name: data.display_name,
    },
  };
}
