/**
 * The forced change-password page (A7), outside the app shell.
 *
 * Needed because a user signed in with a temporary password may do nothing else until they choose
 * their own, so this page has no menu to wander off to. Signed-out visitors go to /login; a user
 * who has no pending change goes to the default page (the Dashboard). The form is a client component; the page frame is
 * the login page's (LoginShell).
 */
import { redirect } from "next/navigation";

import ChangePasswordForm from "@/components/ChangePasswordForm";
import LoginShell from "@/components/login/LoginShell";
import { getSessionState } from "@/lib/auth-server";
import { DEFAULT_PAGE } from "@/lib/default-page";

/** Shows the form to a signed-in user whose password change is pending; redirects everyone else. */
export default async function ChangePasswordPage() {
  const session = await getSessionState();
  if (session.status === "signed-out") {
    redirect("/login");
  }
  if (session.status === "signed-in" && !session.user.must_change_password) {
    redirect(DEFAULT_PAGE);
  }

  return (
    // T-757: the same frame as the login page (background, brand, animation, footer).
    <LoginShell>
      <ChangePasswordForm />
    </LoginShell>
  );
}
