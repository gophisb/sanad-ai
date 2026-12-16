import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { verifyOwnerCookie } from "@/lib/auth";

export async function requireOwnerPage(): Promise<void> {
  const requestHeaders = await headers();
  let authenticated = false;
  try {
    authenticated = await verifyOwnerCookie(requestHeaders.get("cookie"));
  } catch {
    authenticated = false;
  }
  if (!authenticated) redirect("/login");
}

export async function isOwnerAuthenticated(): Promise<boolean> {
  const requestHeaders = await headers();
  try {
    return await verifyOwnerCookie(requestHeaders.get("cookie"));
  } catch {
    return false;
  }
}
