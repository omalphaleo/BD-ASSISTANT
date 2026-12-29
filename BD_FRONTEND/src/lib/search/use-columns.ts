"use client";

/**
 * The Leads table's visible columns for the signed-in user (task T-733).
 *
 * Needed so the choice is applied at once, saved for this user and read back after a refresh or a
 * new sign-in. The first paint uses the default list (the server cannot read browser storage, so
 * server and browser HTML stay equal); the saved choice is applied right after mount.
 */
import { useCallback, useEffect, useState } from "react";

import {
  COLUMN_CHOICES,
  DEFAULT_COLUMNS,
  loadColumns,
  normalizeColumns,
  saveColumns,
  type ColumnId,
} from "@/lib/search/columns";

/** The visible columns of `userId` and the functions that change them. */
export function useLeadColumns(userId: string) {
  const [columns, setColumns] = useState<ColumnId[]>([...DEFAULT_COLUMNS]);

  // Loading from browser storage after mount is the point of this effect.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setColumns(loadColumns(userId));
  }, [userId]);

  const change = useCallback(
    (next: readonly ColumnId[]) => {
      const clean = normalizeColumns(next);
      setColumns(clean);
      saveColumns(userId, clean);
    },
    [userId],
  );

  /** Shows the column when it is hidden, hides it when it is shown. */
  const toggle = useCallback(
    (id: ColumnId) => {
      const has = columns.includes(id);
      change(COLUMN_CHOICES.filter((choice) => (choice.id === id ? !has : columns.includes(choice.id))).map((c) => c.id));
    },
    [columns, change],
  );

  const reset = useCallback(() => change(DEFAULT_COLUMNS), [change]);

  return { columns, toggle, reset };
}
