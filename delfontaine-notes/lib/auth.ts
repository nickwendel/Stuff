export const AUTH_COOKIE = "dn_auth";

/** The cookie holds a hash of the passcode, never the passcode itself. */
export async function passcodeToken(passcode: string): Promise<string> {
  const data = new TextEncoder().encode(`delfontaine-notes:${passcode}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
