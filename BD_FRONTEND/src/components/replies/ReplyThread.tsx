"use client";

/**
 * The conversation of one reply: our emails and the lead's replies, oldest first.
 *
 * Needed so a rep reads what we sent and then, highlighted, what the lead wrote back, without the
 * quoted copy of our email burying it. `ReplyDetail` renders it. Every text is shown as an escaped
 * React text node, never as HTML. A lead's quoted text is never dropped: it sits behind "Show
 * quoted text" when our own email is in the thread, and in an "Original email" card above the reply
 * when it is not (real Microsoft 365 sends keep no copy to show). T-741: the reply the page was
 * opened for shows its category beside "This reply", and its new text is green for a positive
 * category and red for a negative one (`categoryTone`); every other text keeps the normal colour.
 * The thread carries no category of its own for the other replies, so they are not coloured.
 */
import { Fragment, useState } from "react";

import CategoryBadge from "@/components/replies/CategoryBadge";
import Button from "@/components/ui/Button";
import type { ReplyDetail } from "@/lib/replies/api";
import { categoryTextClass, formatWhen } from "@/lib/replies/replies";
import { sortThread, splitQuotedText } from "@/lib/replies/thread";

type Entry = ReplyDetail["thread"][number];

/** Sender line and subject shared by both kinds of message. */
function MessageHeading({ entry, category }: Readonly<{ entry: Entry; category?: string | null }>) {
  return (
    <>
      <header>
        <strong>{entry.direction === "outbound" ? "Our email" : "Their reply"}</strong>
        {entry.is_selected && <span className="badge badge-compact thread-badge">This reply</span>}
        {entry.is_selected && category ? (
          <>
            {" "}
            <CategoryBadge category={category} compact />
          </>
        ) : null}
        <span className="ui-cell-muted"> · {formatWhen(entry.occurred_at)}</span>
      </header>
      <p>
        <strong>{entry.subject || "(no subject)"}</strong>
      </p>
    </>
  );
}

/** One of the lead's replies: the new text highlighted, the quoted email kept out of the way. */
function LeadReply({
  entry,
  hasOurEmail,
  category,
}: Readonly<{ entry: Entry; hasOurEmail: boolean; category?: string | null }>) {
  const [showQuoted, setShowQuoted] = useState(false);
  const { text, quoted } = splitQuotedText(entry.text_body);
  return (
    <>
      {quoted !== null && !hasOurEmail && (
        <article className="card">
          <header>
            <strong>Original email</strong>
          </header>
          <div className="thread-text">{quoted}</div>
        </article>
      )}
      <article className="card thread-reply" aria-current={entry.is_selected ? "true" : undefined}>
        <MessageHeading entry={entry} category={category} />
        <div className={`thread-text thread-new-text ${entry.is_selected ? categoryTextClass(category) : ""}`.trim()}>
          {text}
        </div>
        {quoted !== null && hasOurEmail && (
          <>
            <Button size="sm" aria-expanded={showQuoted} onClick={() => setShowQuoted(!showQuoted)}>
              {showQuoted ? "Hide quoted text" : "Show quoted text"}
            </Button>
            {showQuoted && <div className="thread-text">{quoted}</div>}
          </>
        )}
      </article>
    </>
  );
}

/** Renders every message of the thread in the order they happened. */
export default function ReplyThread({
  thread,
  category,
}: Readonly<{
  thread: readonly Entry[];
  /** The stored category of the reply the page was opened for (the selected entry). */
  category?: string | null;
}>) {
  const hasOurEmail = thread.some((entry) => entry.direction === "outbound");
  return (
    <section aria-label="Conversation">
      <h2>Conversation</h2>
      {sortThread(thread).map((entry, index) => (
        <Fragment key={`${entry.direction}-${entry.occurred_at}-${index}`}>
          {entry.direction === "outbound" ? (
            <article className="card">
              <MessageHeading entry={entry} />
              <div className="thread-text">{entry.text_body}</div>
            </article>
          ) : (
            <LeadReply entry={entry} hasOurEmail={hasOurEmail} category={category} />
          )}
        </Fragment>
      ))}
    </section>
  );
}
