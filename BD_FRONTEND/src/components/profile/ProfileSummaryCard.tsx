/**
 * The full-width summary card at the top of My Profile, in the approved sample's markup (T-720, T-723).
 *
 * Needed so the person sees at a glance who they are signed in as: initials circle, name, role
 * pill, email, status pill, Member Since, Last Login, and the Edit Profile button that unlocks the
 * Personal Details card (T-729: it scrolls there and puts the cursor in Full Name). Read-only; every
 * value comes from the server's profile.
 */
import { formatDateTimeIST, formatMonthYear } from "@/lib/datetime";
import type { ProfileResponse } from "@/lib/profile/api";
import { initialsOf } from "@/lib/profile/display";
import { accountStatus, NOT_RECORDED, roleLabel } from "@/lib/profile/profile";

import { CalendarIcon, ClockIcon, MailIcon, PencilIcon, ShieldIcon } from "./ProfileIcons";
import styles from "./profile.module.css";

/** Renders the summary; `onEdit` switches the Personal Details card to edit mode. */
export default function ProfileSummaryCard({
  profile,
  onEdit,
}: Readonly<{ profile: ProfileResponse; onEdit: () => void }>) {
  const status = accountStatus(profile.status, profile.is_active);
  const shownName = profile.name?.trim() || profile.email;
  return (
    <section className={styles.summary} aria-label="Profile summary">
      <div className={styles.avatar} aria-hidden="true">
        {initialsOf(profile.name, profile.email)}
      </div>
      <div className={styles.identity}>
        <div className={styles.row}>
          <h2 className={styles.name}>{shownName}</h2>
          <span className={`${styles.pill} ${styles.role}`}>
            <ShieldIcon size="i18" />
            {roleLabel(profile.role)}
          </span>
        </div>
        <div className={styles.row}>
          <span className={styles.email}>
            <MailIcon size="i20" />
            {profile.email}
          </span>
          <span className={`${styles.pill} ${status.active ? styles.active : styles.inactive}`}>
            <span className={styles.dot} />
            {status.label}
          </span>
        </div>
      </div>
      <dl className={styles.facts} style={{ margin: 0 }}>
        <div className={styles.fact}>
          <CalendarIcon size="i28" />
          <div>
            <dt className={styles.factLabel}>Member Since</dt>
            <dd style={{ margin: 0 }}>{formatMonthYear(profile.created_at)}</dd>
          </div>
        </div>
        <div className={styles.fact}>
          <ClockIcon size="i28" />
          <div>
            <dt className={styles.factLabel}>Last Login</dt>
            <dd style={{ margin: 0 }}>
              {profile.last_login_at ? formatDateTimeIST(profile.last_login_at) : NOT_RECORDED}
            </dd>
          </div>
        </div>
      </dl>
      <button
        type="button"
        className={`${styles.button} ${styles.navy} ${styles.editButton}`}
        onClick={onEdit}
      >
        <PencilIcon size="i20" />
        Edit Profile
      </button>
    </section>
  );
}
