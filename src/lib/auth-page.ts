/**
 * Open local mode (owner passphrase removed on request).
 * Page guards are intentional no-ops so every screen renders directly.
 */
export async function requireOwnerPage(): Promise<void> {
  /* no authentication gate */
}

export async function isOwnerAuthenticated(): Promise<boolean> {
  return true;
}
