/**
 * The "To do now" row: one clickable chip for each kind of work that is waiting (T-695).
 *
 * Needed so the dashboard shows what to act on without a card for every zero. The server counts;
 * a chip appears only above zero and links to the page where the work is done.
 */
import Link from "next/link";

import type { TodoChip } from "@/lib/dashboard/dashboard";

/** Renders the chips, or says there is nothing to do. */
export default function TodoChips({ chips }: Readonly<{ chips: TodoChip[] }>) {
  return (
    <section className="card dash-todo" aria-labelledby="dash-todo-heading">
      <h2 id="dash-todo-heading">To do now</h2>
      {chips.length === 0 ? (
        <p>Nothing to do right now</p>
      ) : (
        <ul>
          {chips.map((chip) => (
            <li key={chip.key}>
              <Link href={chip.href} className="dash-chip" data-tone={chip.tone}>
                <strong>{chip.count.toLocaleString("en-US")}</strong> {chip.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
