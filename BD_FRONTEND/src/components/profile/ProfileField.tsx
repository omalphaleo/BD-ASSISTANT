/**
 * One labelled field of the My Profile page, in the sample's markup (task T-723).
 *
 * Needed so every visible label is tied to its input or select (htmlFor and id) and the help or
 * error line is tied with aria-describedby. It renders the sample's `field`, `label` and `help`
 * classes only; the control itself is passed in by the caller as a plain element.
 */
import { useId, type ReactNode } from "react";

import styles from "./profile.module.css";

/** Renders the label, the control (given the ids it needs) and the help or error line. */
export default function ProfileField({
  label,
  help,
  error,
  children,
}: Readonly<{
  label: string;
  help?: string;
  error?: string | null;
  /** Receives the id for the control and the id of the note (undefined when there is none). */
  children: (ids: { id: string; describedBy: string | undefined }) => ReactNode;
}>) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? help;
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children({ id, describedBy: note ? noteId : undefined })}
      {note && (
        <p id={noteId} className={`${styles.help} ${error ? styles.error : ""}`.trim()} role={error ? "alert" : undefined}>
          {note}
        </p>
      )}
    </div>
  );
}
