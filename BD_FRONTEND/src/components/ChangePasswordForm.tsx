"use client";

/**
 * The forced "choose a new password" form shown after a first login with a temporary password (A7).
 *
 * Needed so an invited user can replace the emailed temporary password before using the app: the
 * backend refuses every other call until they do. It calls the generated change-password function
 * and then enters the app. The server checks the current password and the 12 to 1024 character
 * rule (D8); the only check here is that the two new-password boxes match, so a typo is caught
 * before sending. Passwords are never stored, logged or shown. The look (T-757) is the login
 * card's: it reuses login.module.css and the login icons, inside the LoginShell frame.
 */
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ArrowRightIcon, LockIcon } from "@/components/login/LoginIcons";
import styles from "@/components/login/login.module.css";
import { changePasswordAuthChangePasswordPost } from "@/lib/api-client";
import { DEFAULT_PAGE } from "@/lib/default-page";

const AFTER_CHANGE_PATH = DEFAULT_PAGE;
const MIN_PASSWORD_LENGTH = 12; // mirrors the server rule (D8) for the hint only; the server decides
const MESSAGE_MISMATCH = "Passwords do not match.";
const MESSAGE_UNREACHABLE = "Cannot reach the server. Please try again later.";
const MESSAGE_GENERIC = "The password could not be changed. Please try again.";

/** Renders the form; on success moves into the app. */
export default function ChangePasswordForm() {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (next !== confirm) {
      setError(MESSAGE_MISMATCH);
      return;
    }
    setSubmitting(true);
    let result: Awaited<ReturnType<typeof changePasswordAuthChangePasswordPost>>;
    try {
      result = await changePasswordAuthChangePasswordPost({
        body: { current_password: current, new_password: next },
      });
    } catch {
      setSubmitting(false);
      setError(MESSAGE_UNREACHABLE);
      return;
    }
    setSubmitting(false);

    if (result.response?.ok) {
      // refresh: re-run the server layout, which now sees the flag cleared.
      router.replace(AFTER_CHANGE_PATH);
      router.refresh();
      return;
    }

    const status = result.response?.status;
    const detail = result.error?.detail;
    if (status === 400 && typeof detail === "string") {
      setError(detail); // the server's own sentence: wrong current password, or same as before
    } else if (status === 422) {
      const items = Array.isArray(detail) ? detail : [];
      setError(items.map((item) => item.msg).join(" ") || MESSAGE_GENERIC);
    } else if (status === undefined) {
      setError(MESSAGE_UNREACHABLE);
    } else {
      setError(MESSAGE_GENERIC);
    }
  }

  /** One password field in the login card's field style; the behaviour is unchanged. */
  function field(
    id: string,
    label: string,
    name: string,
    autoComplete: string,
    value: string,
    onChange: (value: string) => void,
    extra: { minLength?: number; hint?: string } = {},
  ) {
    return (
      <>
        <label className={styles.label} htmlFor={id}>
          {label}
        </label>
        <div className={styles.inputBox}>
          <LockIcon size={28} />
          <input
            id={id}
            className={styles.input}
            type="password"
            name={name}
            autoComplete={autoComplete}
            required
            minLength={extra.minLength}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
        {extra.hint && <small className={styles.hint}>{extra.hint}</small>}
      </>
    );
  }

  return (
    <form className={styles.card} onSubmit={handleSubmit} aria-label="Choose a new password">
      <h2 className={styles.title}>Choose a new password</h2>
      <p className={styles.subtitle}>
        Enter the temporary password from your invite email, then pick your own.
      </p>
      {field("cp-current", "Temporary password", "current-password", "current-password", current, setCurrent)}
      {field("cp-new", "New password", "new-password", "new-password", next, setNext, {
        minLength: MIN_PASSWORD_LENGTH,
        hint: `At least ${MIN_PASSWORD_LENGTH} characters.`,
      })}
      {field("cp-confirm", "Confirm new password", "confirm-password", "new-password", confirm, setConfirm)}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <button className={styles.submit} type="submit" disabled={submitting}>
        {submitting ? (
          "Saving…"
        ) : (
          <>
            Save new password <ArrowRightIcon size={29} />
          </>
        )}
      </button>
    </form>
  );
}
