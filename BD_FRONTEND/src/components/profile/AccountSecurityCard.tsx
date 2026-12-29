"use client";

/**
 * The Account & Security card of My Profile, in the approved sample's markup (T-720, T-723).
 *
 * Needed so a person can see their account facts (user id with a copy button, role, status, date
 * joined, last login) and change their own password. The password goes to `POST
 * /auth/change-password`, which takes the user from the session, checks the current password,
 * limits wrong attempts and signs out every other session of this user (this one stays signed
 * in). The three boxes are cleared after a success; no password is stored, logged or shown here
 * except through the eye button. The box names are placeholders plus aria-labels (the sample has
 * no visible labels there).
 */
import { useId, useState, type FormEvent } from "react";

import { formatDateIST, formatDateTimeIST } from "@/lib/datetime";
import { changePasswordAuthChangePasswordPost, type ProfileResponse } from "@/lib/profile/api";
import {
  accountStatus,
  MESSAGES,
  NOT_RECORDED,
  passwordFailure,
  PASSWORD_MIN_LENGTH,
  roleLabel,
  shortId,
  validatePasswordForm,
  type PasswordErrors,
  type PasswordForm,
} from "@/lib/profile/profile";

import { CopyIcon, EyeIcon, LockIcon, ShieldIcon } from "./ProfileIcons";
import styles from "./profile.module.css";

const EMPTY_FORM: PasswordForm = { current: "", next: "", confirm: "" };
const PASSWORD_RULES = `At least ${PASSWORD_MIN_LENGTH} characters, and different from your current password.`;
const COPIED_RESET_MS = 2500;

/** One password box with the eye button that shows or hides its text. */
function PasswordBox({
  name,
  placeholder,
  autoComplete,
  value,
  onChange,
  error,
  describedBy,
}: Readonly<{
  name: string;
  placeholder: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  onChange: (value: string) => void;
  error?: string;
  describedBy?: string;
}>) {
  const errorId = useId();
  const [visible, setVisible] = useState(false);
  return (
    <>
      <div className={styles.password}>
        <input
          className={styles.input}
          name={name}
          type={visible ? "text" : "password"}
          placeholder={placeholder}
          aria-label={placeholder}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? errorId : undefined, describedBy].filter(Boolean).join(" ") || undefined}
        />
        <button
          type="button"
          className={styles.iconButton}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          onClick={() => setVisible((previous) => !previous)}
        >
          <EyeIcon size="i20" crossed={!visible} />
        </button>
      </div>
      {error && (
        <p id={errorId} className={`${styles.help} ${styles.error}`} role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** Renders the read-only rows and the change-password form. */
export default function AccountSecurityCard({ profile }: Readonly<{ profile: ProfileResponse }>) {
  const status = accountStatus(profile.status, profile.is_active);
  const rulesId = useId();
  const [form, setForm] = useState<PasswordForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copyNote, setCopyNote] = useState<string | null>(null);

  function setField(field: keyof PasswordForm, value: string) {
    setForm((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => ({ ...previous, [field]: undefined }));
    setDone(false);
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(profile.id);
      setCopyNote("User ID copied.");
    } catch {
      setCopyNote("Could not copy. Select the ID and copy it by hand.");
    }
    setTimeout(() => setCopyNote(null), COPIED_RESET_MS);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const found = validatePasswordForm(form);
    setErrors(found);
    setFormError(null);
    setDone(false);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    try {
      const result = await changePasswordAuthChangePasswordPost({
        body: { current_password: form.current, new_password: form.next },
      });
      if (result.response?.ok) {
        setForm(EMPTY_FORM);
        setDone(true);
        return;
      }
      const failedStatus = result.response?.status;
      if (failedStatus === 400) {
        // The server's two 400 messages: wrong current password, or "same as the current one".
        const detail = (result.error as { detail?: unknown } | undefined)?.detail;
        const same = typeof detail === "string" && detail.includes("different");
        setErrors(same ? { next: MESSAGES.newSameAsCurrent } : { current: MESSAGES.wrongCurrent });
        return;
      }
      const failure = passwordFailure(failedStatus);
      if (failure.field === "form") setFormError(failure.message);
      else setErrors({ [failure.field]: failure.message });
    } catch {
      setFormError(MESSAGES.unreachable);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="account-security-title">
      <div className={styles.cardHead}>
        <span className={`${styles.tile} ${styles.tileGreen}`}>
          <ShieldIcon size="i36" />
        </span>
        <div>
          <h2 id="account-security-title" className={styles.cardTitle}>
            Account &amp; Security
          </h2>
          <p className={styles.cardSub}>View account details and manage security</p>
        </div>
      </div>
      <h3 className={styles.band}>Account Information</h3>
      <dl className={styles.info}>
        <dt>User ID</dt>
        <dd>
          <span title={profile.id}>{shortId(profile.id)}</span>
          {profile.id.length > 8 && (
            <button type="button" className={styles.iconButton} aria-label="Copy full user ID" onClick={() => void copyId()}>
              <CopyIcon size="i18" />
            </button>
          )}
        </dd>
      </dl>
      <dl className={styles.info}>
        <dt>Account Role</dt>
        <dd>{roleLabel(profile.role)}</dd>
      </dl>
      <dl className={styles.info}>
        <dt>Account Status</dt>
        <dd>
          <span className={`${styles.pill} ${status.active ? styles.active : styles.inactive}`}>
            <span className={styles.dot} />
            {status.label}
          </span>
        </dd>
      </dl>
      <dl className={styles.info}>
        <dt>Date Joined</dt>
        <dd>{formatDateIST(profile.created_at)}</dd>
      </dl>
      <dl className={styles.info}>
        <dt>Last Login</dt>
        <dd>{profile.last_login_at ? formatDateTimeIST(profile.last_login_at) : NOT_RECORDED}</dd>
      </dl>
      <p className="visually-hidden" role="status">
        {copyNote}
      </p>
      {copyNote && (
        <p className={styles.help} aria-hidden="true">
          {copyNote}
        </p>
      )}
      <hr className={styles.rule} />
      {/* display: contents, so the form does not change the card layout. */}
      <form className={styles.passwordForm} onSubmit={submit} noValidate aria-label="Change password">
        <h3 className={styles.section}>
          <LockIcon size="i24" />
          Change Password
        </h3>
        <PasswordBox
          name="current-password"
          placeholder="Current Password"
          autoComplete="current-password"
          value={form.current}
          onChange={(value) => setField("current", value)}
          error={errors.current}
        />
        <PasswordBox
          name="new-password"
          placeholder="New Password"
          autoComplete="new-password"
          value={form.next}
          onChange={(value) => setField("next", value)}
          error={errors.next}
          describedBy={rulesId}
        />
        <PasswordBox
          name="confirm-new-password"
          placeholder="Confirm New Password"
          autoComplete="new-password"
          value={form.confirm}
          onChange={(value) => setField("confirm", value)}
          error={errors.confirm}
        />
        <p id={rulesId} className={styles.help}>
          {PASSWORD_RULES}
        </p>
        {formError && (
          <p className={`${styles.help} ${styles.error}`} role="alert">
            {formError}
          </p>
        )}
        {done && (
          <p className={styles.success} role="status">
            Password updated. Your other sessions were signed out.
          </p>
        )}
        <div className={styles.bottom}>
          <button
            type="submit"
            className={`${styles.button} ${styles.navy} ${styles.wide}`}
            disabled={saving}
            aria-busy={saving || undefined}
          >
            <LockIcon size="i20" />
            Update Password
          </button>
        </div>
      </form>
    </section>
  );
}
