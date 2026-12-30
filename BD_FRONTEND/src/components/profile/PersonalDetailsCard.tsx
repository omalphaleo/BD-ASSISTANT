"use client";

/**
 * The Personal Details card of My Profile, in the approved sample's markup (T-720, T-723).
 *
 * Needed so a person can correct their own name, phone, job title and department. The four fields
 * are always editable (T-729): white with the light border, "Not added" is a grey placeholder and
 * never a value. Edit Profile (in the summary card) scrolls here and puts the cursor in Full Name.
 * Cancel and Save Changes switch on as soon as something differs from the saved values; Cancel
 * restores them; a failed save keeps what was typed. Email is always grey and read-only. The app
 * stores one name, so it is one "Full Name" field. The server checks every rule again.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";

import { useToast } from "@/components/ui/Toast";
import { updateMyProfileUsersMePatch, type ProfileResponse } from "@/lib/profile/api";
import {
  MESSAGES,
  NOT_ADDED,
  profileBody,
  serverProfileErrors,
  TEXT_MAX_LENGTH,
  validateProfile,
  type ProfileDraft,
  type ProfileErrors,
} from "@/lib/profile/profile";

import { PersonIcon } from "./ProfileIcons";
import ProfileField from "./ProfileField";
import styles from "./profile.module.css";

/** Under the three fields that go into the sender's email signature (T-742). */
const SIGNATURE_HELP = "Shown in your email signature";

/** The saved values as text-box strings. */
function draftOf(profile: ProfileResponse): ProfileDraft {
  return {
    name: profile.name ?? "",
    phone: profile.phone ?? "",
    job_title: profile.job_title ?? "",
    department: profile.department ?? "",
  };
}

/** Renders the form. */
export default function PersonalDetailsCard({
  profile,
  focusSignal,
  onSaved,
}: Readonly<{
  profile: ProfileResponse;
  /** Changes each time Edit Profile is clicked: scroll to this card and focus Full Name. */
  focusSignal: number;
  onSaved: (profile: ProfileResponse) => void;
}>) {
  const [draft, setDraft] = useState<ProfileDraft>(() => draftOf(profile));
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState(false);
  const firstField = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLFormElement>(null);
  const notify = useToast();
  const saved = draftOf(profile);
  const dirty = (Object.keys(saved) as (keyof ProfileDraft)[]).some((field) => draft[field] !== saved[field]);

  // Edit Profile: bring this card into view and put the cursor in Full Name.
  const firstSignal = useRef(focusSignal);
  useEffect(() => {
    if (focusSignal === firstSignal.current) return;
    cardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    firstField.current?.focus();
  }, [focusSignal]);

  function set(field: keyof ProfileDraft, value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => ({ ...previous, [field]: undefined }));
    setSavedNote(false);
  }

  function cancel() {
    setDraft(draftOf(profile));
    setErrors({});
    setFormError(null);
    setSavedNote(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || saving) return;
    const found = validateProfile(draft);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      const result = await updateMyProfileUsersMePatch({ body: profileBody(draft) });
      if (result.data) {
        onSaved(result.data);
        setDraft(draftOf(result.data)); // what the server stored (trimmed, empty optional values cleared)
        setSavedNote(true);
        notify("Profile saved.", "success");
        return;
      }
      const status = result.response?.status;
      if (status === 422) {
        const fromServer = serverProfileErrors((result.error as { detail?: unknown } | undefined)?.detail);
        setErrors(fromServer);
        if (Object.keys(fromServer).length === 0) setFormError(MESSAGES.generic);
      } else {
        setFormError(status === undefined ? MESSAGES.unreachable : MESSAGES.generic);
      }
    } catch {
      setFormError(MESSAGES.unreachable);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={cardRef} className={styles.card} onSubmit={save} noValidate aria-label="Personal details">
      <div className={styles.cardHead}>
        <span className={`${styles.tile} ${styles.tileBlue}`}>
          <PersonIcon size="i36" />
        </span>
        <div>
          <h2 className={styles.cardTitle}>Personal Details</h2>
          <p className={styles.cardSub}>Update your personal information</p>
        </div>
      </div>
      <ProfileField label="Full Name" error={errors.name}>
        {({ id, describedBy }) => (
          <input
            id={id}
            ref={firstField}
            className={styles.input}
            name="name"
            autoComplete="name"
            required
            maxLength={255}
            value={draft.name}
            onChange={(event) => set("name", event.target.value)}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy}
          />
        )}
      </ProfileField>
      <ProfileField label="Email Address" help="Ask an admin to change your email">
        {({ id, describedBy }) => (
          <input
            id={id}
            className={styles.input}
            name="email"
            type="email"
            autoComplete="email"
            readOnly
            value={profile.email}
            aria-describedby={describedBy}
          />
        )}
      </ProfileField>
      <ProfileField label="Phone Number" error={errors.phone} help={SIGNATURE_HELP}>
        {({ id, describedBy }) => (
          <input
            id={id}
            className={styles.input}
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder={NOT_ADDED}
            value={draft.phone}
            onChange={(event) => set("phone", event.target.value)}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={describedBy}
          />
        )}
      </ProfileField>
      <div className={styles.two}>
        <ProfileField label="Job Title" error={errors.job_title} help={SIGNATURE_HELP}>
          {({ id, describedBy }) => (
            <input
              id={id}
              className={styles.input}
              name="job_title"
              autoComplete="organization-title"
              placeholder={NOT_ADDED}
              maxLength={TEXT_MAX_LENGTH}
              value={draft.job_title}
              onChange={(event) => set("job_title", event.target.value)}
              aria-invalid={errors.job_title ? true : undefined}
              aria-describedby={describedBy}
            />
          )}
        </ProfileField>
        <ProfileField label="Department" error={errors.department} help={SIGNATURE_HELP}>
          {({ id, describedBy }) => (
            <input
              id={id}
              className={styles.input}
              name="department"
              autoComplete="off"
              placeholder={NOT_ADDED}
              maxLength={TEXT_MAX_LENGTH}
              value={draft.department}
              onChange={(event) => set("department", event.target.value)}
              aria-invalid={errors.department ? true : undefined}
              aria-describedby={describedBy}
            />
          )}
        </ProfileField>
      </div>
      {formError && (
        <p className={`${styles.help} ${styles.error}`} role="alert">
          {formError}
        </p>
      )}
      {savedNote && (
        <p className={styles.success} role="status">
          Profile saved.
        </p>
      )}
      <div className={`${styles.actions} ${styles.bottom}`}>
        <button
          type="button"
          className={`${styles.button} ${styles.plain}`}
          onClick={cancel}
          disabled={!dirty || saving}
        >
          Cancel
        </button>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          disabled={!dirty || saving}
          aria-busy={saving || undefined}
        >
          Save Changes
        </button>
      </div>
    </form>
  );
}
