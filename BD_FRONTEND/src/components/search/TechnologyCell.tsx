"use client";

/**
 * The Technology cell of the Leads table (task T-733): the first two technology names and "+N".
 *
 * Needed so a company with many technologies still fits one line. With more than two, the whole
 * list is in a tooltip that opens on hover and on keyboard focus (the cell is then a tab stop).
 * With two or fewer, long names are cut with "..." and the shared TruncatedText shows them in full.
 * An empty list shows "—". Inside a table with the cut-off tooltip the cell only marks itself (the
 * whole list, "always show") and the table draws the one tooltip (T-767).
 */
import { useContext } from "react";

import { CutOffTooltipContext } from "@/components/ui/CutOffTooltip";
import TruncatedText from "@/components/ui/TruncatedText";
import Tooltip from "@/components/ui/Tooltip";
import ui from "@/components/ui/ui.module.css";
import { EMPTY_CELL } from "@/lib/search/format";

/** How many names are written out before "+N". */
const SHOWN = 2;

/** Renders the cell for one company's technology list. */
export default function TechnologyCell({ technologies }: Readonly<{ technologies: readonly string[] }>) {
  const tableDrawsTooltip = useContext(CutOffTooltipContext);
  if (technologies.length === 0) return <span>{EMPTY_CELL}</span>;
  const rest = technologies.length - SHOWN;
  const first = technologies.slice(0, SHOWN).join(", ");
  if (rest <= 0) return <TruncatedText text={first} />;
  if (tableDrawsTooltip) {
    return (
      <span className={ui.truncated} tabIndex={0} data-tip-force data-full-text={technologies.join(", ")}>
        {first} +{rest}
      </span>
    );
  }
  return (
    <Tooltip text={technologies.join(", ")}>
      <span className={ui.truncated} tabIndex={0}>
        {first} +{rest}
      </span>
    </Tooltip>
  );
}
