"use client";

/**
 * One circle per email of a lead's sequence, joined by a thin line, then a Replied circle (T-738).
 *
 * Needed so the lead list shows at a glance which emails each lead got. Each circle has its state
 * as a mark inside it (check, cross, dash, reply arrow, eye for an opened email, or empty for
 * waiting), never colour alone,
 * and its text ("First email: sent 28 Dec 2026, 11:40 AM IST") on hover and keyboard focus and to
 * screen readers. With more than six circles they are smaller so the column does not scroll.
 * Draws only what the server sends. T-751: with `reply` the Replied circle is a link that opens
 * that reply in the Inbox (hand cursor, 32px click area, "Read reply from <name>").
 */
import Link from "next/link";

import Tooltip from "@/components/ui/Tooltip";
import type { DashboardProgressStep } from "@/lib/dashboard/api";
import { progressText, readReplyLabel, repliedCircleText } from "@/lib/dashboard/dashboard";

/** More circles than this are drawn smaller. */
const DENSE_FROM = 7;

/** The mark drawn inside a circle of each state (waiting is empty). Also used by the legend. */
export const STATE_MARKS: Record<string, string | null> = {
  sent: "M5 12.5l4.5 4.5L19 7.5",
  // T-769: a sent email that was opened: an amber circle with an eye instead of the check.
  opened: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12ZM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z",
  failed: "M7 7l10 10M17 7L7 17",
  stopped: "M7 12h10",
  replied: "M10 7L5 12l5 5M5 12h8a6 6 0 0 1 6 6",
  waiting: null,
};

/** One circle of a state with its mark inside; the legend uses it too (decorative, no text of its own). */
export function StateCircle({ state, small = false }: Readonly<{ state: string; small?: boolean }>) {
  const mark = STATE_MARKS[state];
  return (
    <span className={small ? "dash-circle dash-circle-small" : "dash-circle"} data-state={state} aria-hidden="true">
      {mark && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d={mark} />
        </svg>
      )}
    </span>
  );
}

/** Where the Replied circle leads: the Inbox address of the reply, the lead's name, and a hook run on a plain click. */
export type ReplyLink = Readonly<{ href: string; name: string; onOpen: () => void }>;

/** Renders the row of circles, or a dash when no email is prepared. */
export default function EmailProgressDots({
  steps,
  reply,
}: Readonly<{ steps: readonly DashboardProgressStep[]; reply?: ReplyLink }>) {
  if (steps.length === 0) return <span>–</span>;
  return (
    <ul className="dash-progress" aria-label="Email progress" data-dense={steps.length >= DENSE_FROM || undefined}>
      {steps.map((step) => {
        const text = progressText(step);
        // An opened email replaces the sent check by the eye; every other state is as the server says.
        const state = step.state === "sent" && step.opened_at ? "opened" : step.state;
        const mark = STATE_MARKS[state];
        if (reply && step.state === "replied") {
          const label = readReplyLabel(reply.name);
          return (
            <li key={step.step}>
              <Tooltip text={repliedCircleText(step.at)}>
                <Link
                  href={reply.href}
                  className="dash-circle-link"
                  aria-label={label}
                  onClick={(event) => {
                    if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)) reply.onOpen();
                  }}
                >
                  <span className="dash-circle" data-state="replied" aria-hidden="true">
                    {mark && (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <path d={mark} />
                      </svg>
                    )}
                  </span>
                </Link>
              </Tooltip>
            </li>
          );
        }
        return (
          <li key={step.step}>
            <Tooltip text={text}>
              <span className="dash-circle" data-state={state} role="img" aria-label={text} tabIndex={0}>
                {mark && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={mark} />
                  </svg>
                )}
              </span>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}
