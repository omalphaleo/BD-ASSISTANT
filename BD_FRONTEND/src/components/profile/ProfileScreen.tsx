"use client";

/**
 * The My Profile screen: a summary card over Personal Details, Account & Security and
 * Preferences & Notifications (task T-720).
 *
 * Needed so every signed-in person (rep or admin) can see and change their own details, password
 * and preferences in one place. It loads the caller's own profile from `GET /users/me` (the server
 * decides who that is; the screen never names a user id), holds the saved profile and whether the
 * personal fields are being edited, and passes them to the cards. A save updates the shell's user
 * (`useUpdateCurrentUser`) so the sidebar, header and dates follow at once, without a page reload.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useUpdateCurrentUser } from "@/lib/auth-context";
import { myProfileUsersMeGet, type ProfileResponse } from "@/lib/profile/api";
import { takeProfileFlash } from "@/lib/profile/flash";
import { MESSAGES } from "@/lib/profile/profile";

import AccountSecurityCard from "./AccountSecurityCard";
import PersonalDetailsCard from "./PersonalDetailsCard";
import PreferencesCard from "./PreferencesCard";
import styles from "./profile.module.css";
import ProfileSummaryCard from "./ProfileSummaryCard";

type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; profile: ProfileResponse };

/** Renders the page header and the four cards. */
export default function ProfileScreen() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  // Edit Profile only moves the cursor to Personal Details; the fields are always editable (T-729).
  const [editSignal, setEditSignal] = useState(0);
  const updateShellUser = useUpdateCurrentUser();
  const notify = useToast();

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const result = await myProfileUsersMeGet();
      if (result.data) setState({ kind: "ready", profile: result.data });
      else setState({ kind: "error", message: MESSAGES.generic });
    } catch {
      setState({ kind: "error", message: MESSAGES.unreachable });
    }
  }, []);

  useEffect(() => {
    // Loading on mount is the point of this effect; the state change is the result of the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // A message left by a preferences save that re-drew the page (see lib/profile/flash.ts).
  const flashShown = useRef(false);
  useEffect(() => {
    if (state.kind !== "ready" || flashShown.current) return;
    flashShown.current = true;
    const message = takeProfileFlash();
    if (message) notify(message, "success");
  }, [state, notify]);

  /** A save came back: keep the new profile and tell the shell the new name and preferences. */
  const applySaved = useCallback(
    (profile: ProfileResponse) => {
      setState({ kind: "ready", profile });
      updateShellUser({
        name: profile.name,
        time_zone: profile.time_zone,
        date_format: profile.date_format,
      });
    },
    [updateShellUser],
  );

  return (
    <section className={styles.page} aria-label="My Profile">
      <h1 className={styles.title}>My Profile</h1>
      <p className={styles.lead}>Manage your personal information, account settings and preferences.</p>
      {state.kind === "loading" && <Skeleton lines={8} label="Loading your profile…" />}
      {state.kind === "error" && (
        <ErrorState title="Your profile could not be loaded" message={state.message} onRetry={() => void load()} />
      )}
      {state.kind === "ready" && (
        <>
          <ProfileSummaryCard profile={state.profile} onEdit={() => setEditSignal((count) => count + 1)} />
          <div className={styles.cards}>
          <PersonalDetailsCard
            profile={state.profile}
            focusSignal={editSignal}
            onSaved={applySaved}
          />
          <AccountSecurityCard profile={state.profile} />
          <PreferencesCard profile={state.profile} onSaved={applySaved} />
          </div>
        </>
      )}
    </section>
  );
}
