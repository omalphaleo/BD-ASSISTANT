"use client";

/**
 * React context that hands the signed-in user to client components (tasks B3, B12).
 *
 * Needed so the navigation can show the user's email and role without each component calling
 * the API, and (B12) so the session's CSRF token reaches the browser. The server layout loads
 * the user once per page load and seeds this provider; it makes no request of its own and holds
 * no access rules (the server enforces access). The token goes straight into the in-memory store
 * in `lib/csrf.ts` and is never put in the context, so no component can read or log it.
 */
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { UserResponse } from "./api-client";
import { setCsrfToken } from "./csrf";
import { setDatePreferences } from "./datetime";

/**
 * The signed-in user as the shell knows it: the `/auth/me` identity plus the display name and
 * date preferences that My Profile can change (T-720). The extra fields are optional so a user
 * object without them (older callers, tests) still works.
 */
export type ShellUser = UserResponse & {
  name?: string | null;
  time_zone?: string;
  date_format?: string;
};

type AuthContextValue = {
  user: ShellUser;
  /** Merges new values into the user, so the sidebar, header and dates follow a profile save at once. */
  updateUser: (changes: Partial<ShellUser>) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Provides the already-loaded signed-in user to everything below it and remembers the CSRF
 * token. A full page load or `router.refresh()` re-runs the layout, so the token is renewed
 * whenever the session is re-checked. The user is kept in state so `updateUser` can change the
 * name or date preferences without a reload; when the date preferences change, the page content
 * below is re-created once so dates already on screen are drawn again in the new style.
 */
export function AuthProvider({
  user,
  csrfToken,
  children,
}: Readonly<{ user: ShellUser; csrfToken: string; children: ReactNode }>) {
  const [current, setCurrent] = useState<ShellUser>(user);
  const [dateEpoch, setDateEpoch] = useState(0);

  // A fresh answer from the server layout (full load or router.refresh) replaces local edits.
  // Done while rendering (React's "adjust state on a prop change" pattern), not in an effect.
  const [serverUser, setServerUser] = useState(user);
  if (user !== serverUser) {
    setServerUser(user);
    setCurrent(user);
  }

  // An effect, not the render body: remembering the token is a side effect outside React.
  useEffect(() => {
    setCsrfToken(csrfToken);
  }, [csrfToken]);

  // Applied after mount, not while rendering: the server render cannot hold per-user state, and
  // drawing the first paint with the defaults keeps server and browser HTML identical. A user
  // with other preferences gets one re-draw (the key below) right after hydration.
  useEffect(() => {
    if (setDatePreferences(current.time_zone, current.date_format)) {
      // The re-draw is the point of this effect (see the comment above).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDateEpoch((epoch) => epoch + 1);
    }
  }, [current.time_zone, current.date_format]);

  const updateUser = useCallback((changes: Partial<ShellUser>) => {
    setCurrent((previous) => ({ ...previous, ...changes }));
  }, []);

  const value = useMemo(() => ({ user: current, updateUser }), [current, updateUser]);

  return (
    <AuthContext.Provider value={value}>
      <Fragment key={dateEpoch}>{children}</Fragment>
    </AuthContext.Provider>
  );
}

/** The signed-in user, or null outside an AuthProvider (for display-only choices such as hiding a control). */
export function useOptionalCurrentUser(): ShellUser | null {
  return useContext(AuthContext)?.user ?? null;
}

/**
 * Returns the signed-in user.
 *
 * Raises:
 *   Error: when used outside `AuthProvider` (only the `(app)` layout provides it).
 */
export function useCurrentUser(): ShellUser {
  const user = useOptionalCurrentUser();
  if (!user) {
    throw new Error("useCurrentUser must be used inside AuthProvider.");
  }
  return user;
}

/** Returns the function that updates the signed-in user in place (no-op outside an AuthProvider). */
export function useUpdateCurrentUser(): (changes: Partial<ShellUser>) => void {
  return useContext(AuthContext)?.updateUser ?? (() => {});
}
