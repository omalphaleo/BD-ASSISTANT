/**
 * Home route "/" (task B3): only decides where to send the visitor.
 *
 * Replaces the B1 placeholder. Signed-in visitors go to the default page (the Dashboard, T-768),
 * everyone else to /login. It renders nothing itself and holds no business rules.
 */
import { redirect } from "next/navigation";

import { getSessionState } from "@/lib/auth-server";
import { DEFAULT_PAGE } from "@/lib/default-page";

/** Redirects by session state; never renders content. */
export default async function HomePage() {
  const session = await getSessionState();
  redirect(session.status === "signed-in" ? DEFAULT_PAGE : "/login");
}
