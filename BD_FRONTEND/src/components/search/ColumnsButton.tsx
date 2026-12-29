"use client";

/**
 * The "Columns" button of the Leads page and its panel (task T-733).
 *
 * Needed so each user can choose which columns the table shows. The panel has one checkbox per
 * column (Name and Action are ticked and locked), changes the table at once, and has "Reset to
 * default". It opens under the button, scrolls when taller than the window, closes with Esc (focus
 * returns to the button) or a click outside, and moves focus to its first checkbox when it opens.
 * It only changes what is visible: filters, the selection and the export are not touched.
 */
import { useEffect, useId, useRef, useState } from "react";

import styles from "@/components/search/search.module.css";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import { COLUMN_CHOICES, isDefaultColumns, LOCKED_COLUMNS, type ColumnId } from "@/lib/search/columns";

/** Renders the button; `visible` is the list of shown columns. */
export default function ColumnsButton({
  visible,
  onToggle,
  onReset,
}: Readonly<{
  visible: readonly ColumnId[];
  onToggle: (id: ColumnId) => void;
  onReset: () => void;
}>) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // Focus the first checkbox that can be changed when the panel opens.
  useEffect(() => {
    if (open) boxRef.current?.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus();
  }, [open]);

  // A click or focus outside closes the panel.
  useEffect(() => {
    if (!open) return;
    function outside(event: Event) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  return (
    <div
      className={styles.columnsBox}
      ref={boxRef}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <Button
        ref={buttonRef}
        variant="secondary"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <svg
          className={styles.buttonIcon}
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M9 4v16M15 4v16" />
        </svg>
        Columns
      </Button>
      {open && (
        <div id={panelId} className={styles.columnsPanel} role="dialog" aria-label="Choose columns">
          <p className={styles.columnsTitle}>Columns shown</p>
          <ul className={styles.columnsList}>
            <li>
              <Checkbox checked disabled readOnly>
                {LOCKED_COLUMNS[0].label}
              </Checkbox>
            </li>
            {COLUMN_CHOICES.map((choice) => (
              <li key={choice.id}>
                <Checkbox checked={visible.includes(choice.id)} onChange={() => onToggle(choice.id)}>
                  {choice.label}
                </Checkbox>
              </li>
            ))}
            <li>
              <Checkbox checked disabled readOnly>
                {LOCKED_COLUMNS[1].label}
              </Checkbox>
            </li>
          </ul>
          <Button variant="tertiary" size="sm" onClick={onReset} disabled={isDefaultColumns(visible)}>
            Reset to default
          </Button>
        </div>
      )}
    </div>
  );
}
