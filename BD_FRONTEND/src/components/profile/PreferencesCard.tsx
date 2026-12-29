"use client";

/**
 * The Preferences & Notifications card of My Profile, in the approved sample's markup (T-720, T-723).
 *
 * Needed so a person can choose how dates and times are shown (time zone and date format, applied
 * app-wide by `lib/datetime.ts`; stored dates, the sending schedule, date pickers and the
 * Dashboard's IST day grouping do not change) and which new bell alerts they get (three switches,
 * all on by default; off means no NEW alerts of that group, old alerts stay, and unsubscribe
 * alerts are always sent). Language is plain read-only text. Save Preferences stays disabled until
 * something differs from the saved values and saves everything in one call.
 */
import { useId, useState, type ReactNode } from "react";

import { useToast } from "@/components/ui/Toast";
import { getDatePreferences, type DateFormatName } from "@/lib/datetime";
import { setProfileFlash } from "@/lib/profile/flash";
import { updateMyPreferencesUsersMePreferencesPatch, type ProfileResponse } from "@/lib/profile/api";
import { DATE_FORMAT_OPTIONS, MESSAGES, timeZoneOptions } from "@/lib/profile/profile";

import { BellIcon, ChevronIcon, GearIcon, InfoIcon, ShieldIcon, WarningIcon } from "./ProfileIcons";
import ProfileField from "./ProfileField";
import styles from "./profile.module.css";

type Prefs = {
  time_zone: string;
  date_format: DateFormatName;
  notify_approval_requests: boolean;
  notify_send_failures: boolean;
  notify_system: boolean;
};

type SwitchKey = "notify_approval_requests" | "notify_send_failures" | "notify_system";

const SWITCHES: readonly { key: SwitchKey; label: string; hint: string; icon: ReactNode }[] = [
  {
    key: "notify_approval_requests",
    label: "Campaign Approval Requests",
    hint: "Approval, custom-settings and paused-campaign change requests and their decisions.",
    icon: <ShieldIcon size="i24" tone="blue" />,
  },
  {
    key: "notify_send_failures",
    label: "Email Sending Failures",
    hint: "Emails that could not be sent, mailboxes that need reconnecting, and paused sending.",
    icon: <WarningIcon size="i24" tone="red" />,
  },
  {
    key: "notify_system",
    label: "System Notifications",
    hint: "Everything else: replies, draft problems, follow-up reminders and mailbox approvals.",
    icon: <InfoIcon size="i24" tone="purple" />,
  },
];

/** The preference values of a profile. */
function prefsOf(profile: ProfileResponse): Prefs {
  return {
    time_zone: profile.time_zone,
    date_format: profile.date_format as DateFormatName,
    notify_approval_requests: profile.notify_approval_requests,
    notify_send_failures: profile.notify_send_failures,
    notify_system: profile.notify_system,
  };
}

/** One alert row: icon, name and help, and a switch button (role="switch") that reports its state. */
function AlertRow({
  item,
  checked,
  onToggle,
}: Readonly<{ item: (typeof SWITCHES)[number]; checked: boolean; onToggle: () => void }>) {
  const id = useId();
  return (
    <div className={styles.pref}>
      {item.icon}
      <div className={styles.prefText}>
        <span id={`${id}-label`}>{item.label}</span>
        <p id={`${id}-hint`} className={styles.help}>
          {item.hint}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        className={styles.switch}
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        onClick={onToggle}
      />
    </div>
  );
}

/** Renders Time Zone, Language, Date Format, the switches and Save Preferences. */
export default function PreferencesCard({
  profile,
  onSaved,
}: Readonly<{ profile: ProfileResponse; onSaved: (profile: ProfileResponse) => void }>) {
  const saved = prefsOf(profile);
  const [draft, setDraft] = useState<Prefs>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notify = useToast();
  const groupId = useId();

  const changed = (Object.keys(saved) as (keyof Prefs)[]).some((key) => draft[key] !== saved[key]);

  async function save() {
    if (!changed || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await updateMyPreferencesUsersMePreferencesPatch({ body: draft });
      if (result.data) {
        // A new zone or format re-draws the page once (so all dates follow); keep the message
        // for after that re-draw, otherwise show it now.
        const current = getDatePreferences();
        const redraws = draft.time_zone !== current.timeZone || draft.date_format !== current.dateFormat;
        if (redraws) setProfileFlash("Preferences saved.");
        else notify("Preferences saved.", "success");
        onSaved(result.data);
        setDraft(prefsOf(result.data));
        return;
      }
      const status = result.response?.status;
      setError(status === undefined ? MESSAGES.unreachable : MESSAGES.generic);
    } catch {
      setError(MESSAGES.unreachable);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="preferences-title">
      <div className={styles.cardHead}>
        <span className={`${styles.tile} ${styles.tileBlue}`}>
          <GearIcon size="i36" />
        </span>
        <div>
          <h2 id="preferences-title" className={styles.cardTitle}>
            Preferences &amp; Notifications
          </h2>
          <p className={styles.cardSub}>Customize your preferences</p>
        </div>
      </div>
      <ProfileField
        label="Time Zone"
        help="Changes how dates and times are shown. It does not change when emails are sent."
      >
        {({ id, describedBy }) => (
          <div className={styles.select}>
            <select
              id={id}
              className={styles.input}
              name="time_zone"
              value={draft.time_zone}
              aria-describedby={describedBy}
              onChange={(event) => setDraft((previous) => ({ ...previous, time_zone: event.target.value }))}
            >
              {timeZoneOptions(saved.time_zone).map((zone) => (
                <option key={zone.value} value={zone.value}>
                  {zone.label}
                </option>
              ))}
            </select>
            <ChevronIcon size="i20" />
          </div>
        )}
      </ProfileField>
      <ProfileField label="Language">
        {({ id }) => <input id={id} className={styles.input} readOnly value="English" />}
      </ProfileField>
      <ProfileField label="Date Format">
        {({ id, describedBy }) => (
          <div className={styles.select}>
            <select
              id={id}
              className={styles.input}
              name="date_format"
              value={draft.date_format}
              aria-describedby={describedBy}
              onChange={(event) =>
                setDraft((previous) => ({ ...previous, date_format: event.target.value as DateFormatName }))
              }
            >
              {DATE_FORMAT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronIcon size="i20" />
          </div>
        )}
      </ProfileField>
      <h3 id={groupId} className={styles.section}>
        <BellIcon size="i24" />
        Notification Preferences
      </h3>
      <div role="group" aria-labelledby={groupId}>
        {SWITCHES.map((item) => (
          <AlertRow
            key={item.key}
            item={item}
            checked={draft[item.key]}
            onToggle={() => setDraft((previous) => ({ ...previous, [item.key]: !previous[item.key] }))}
          />
        ))}
      </div>
      <p className={styles.help}>
        Switching one off only stops new alerts in the bell; earlier alerts stay. Unsubscribe and opt-out alerts are
        always sent.
      </p>
      {error && (
        <p className={`${styles.help} ${styles.error}`} role="alert">
          {error}
        </p>
      )}
      <div className={`${styles.actions} ${styles.bottom}`}>
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          onClick={() => void save()}
          disabled={!changed || saving}
          aria-busy={saving || undefined}
        >
          Save Preferences
        </button>
      </div>
    </section>
  );
}
