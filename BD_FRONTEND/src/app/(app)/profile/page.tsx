/**
 * The My Profile route (tasks B3, T-720).
 *
 * Needed so every signed-in person (rep or admin) can open /profile from the account menu and
 * manage their own details, password and preferences. The screen reads and saves only the caller's
 * own account through the profile API; the server decides everything.
 */
import ProfileScreen from "@/components/profile/ProfileScreen";

/** Renders the My Profile screen. */
export default function ProfilePage() {
  return <ProfileScreen />;
}
