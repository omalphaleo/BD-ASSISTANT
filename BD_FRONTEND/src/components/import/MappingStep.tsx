"use client";

/**
 * "Choose columns" step of the import wizard (tasks M2-A2 UI, T-734; D-040, D-049, D-069, Q-IMPORT-11).
 *
 * Needed so the uploader chooses, before any lead is saved, which file columns are imported: one
 * row per column with a checkbox, the header, up to three sample values and an "Import as" field.
 * The fields are suggested by the existing matching (built-in names, saved source profiles); the
 * main ones (name, title, company, industry, company size, technology, location, email) start
 * ticked, other columns start unticked, a column with no matching field says "Not matched" and
 * cannot be ticked until a field is chosen. The required fields (D-069) are ticked and locked; if
 * the file lacks one, the step says which and Import stays off. A ticked column is saved with its
 * field, an unticked one as "no field", so the import job reads exactly the ticked columns and an
 * existing lead is never changed by a column that was left out. The choice belongs to this file
 * only; it does not change Settings or any saved profile. Field lists, aliases and the
 * required-field rule come from the server; the hints here are a courtesy and the server's 422 is
 * the source of truth. The source profile bar (ProfileBar, D-114) stays above the table, and
 * "Save as profile" still offers to store the ticked columns as a new profile (CreateProfileSection,
 * T-292) when the uploader asks for it.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";

import SearchableSelect, { type SelectOption } from "@/components/SearchableSelect";
import "@/lib/api-client";
import {
  listTargetFieldsImportsTargetFieldsGet,
  putMappingImportsImportIdMappingPut,
  readMappingImportsImportIdMappingGet,
  saveAsProfileDefaultImportsImportIdMappingSaveAsDefaultPost,
} from "@/lib/api/sdk.gen";
import type { MappingResponse, ProfileOptionResponse, TargetFieldResponse } from "@/lib/api/types.gen";
import { errorMessage } from "@/lib/import/errors";
import {
  choicesFromColumns,
  defaultChoices,
  duplicateTargets,
  groupFields,
  missingNotedFields,
  missingRequired,
  toEntries,
  type Choices,
} from "@/lib/import/mapping-form";
import { blockingIssueText } from "@/lib/import/messages";

import CreateProfileSection from "@/components/import/CreateProfileSection";
import ProfileBar from "@/components/import/ProfileBar";

// `cancel` is the Cancel link, placed by the host so it sits in the action row.
type Props = Readonly<{
  importId: string;
  onDone: () => void;
  cancel?: ReactNode;
  // The import's saved profile and country; retain both when applying another profile.
  initialProfileId?: string | null;
  initialCountry?: string | null;
}>;

const NOT_MATCHED = "";
const NO_HEADER_LABEL = "(no header)";
const NO_SAMPLE = "—";
// Shown over the disabled box of a column with no field, so the user knows what unlocks it.
const NOT_MATCHED_TOOLTIP = "Choose a field under Import as first";

/** Renders the profile bar, the column table and the Import, Reset to default and Cancel buttons. */
export default function MappingStep({
  importId,
  onDone,
  cancel,
  initialProfileId = null,
  initialCountry = null,
}: Props) {
  const [mapping, setMapping] = useState<MappingResponse | null>(null);
  const [fields, setFields] = useState<TargetFieldResponse[]>([]);
  const [choices, setChoices] = useState<Choices>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Popup listing what still blocks the import, when the server reports it after the save.
  const [issues, setIssues] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [offerProfileCreation, setOfferProfileCreation] = useState(false);
  // A profile created from the ticked columns; the top bar adds and selects it (T-292).
  const [addedProfile, setAddedProfile] = useState<ProfileOptionResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [current, targets] = await Promise.all([
        readMappingImportsImportIdMappingGet({ path: { import_id: importId } }),
        listTargetFieldsImportsTargetFieldsGet(),
      ]);
      if (cancelled) return;
      if (current.data && targets.data) {
        setMapping(current.data);
        setFields(targets.data);
        setChoices(choicesFromColumns(current.data.columns));
      } else {
        const failed = current.data ? targets : current;
        setError(errorMessage(failed.error, failed.response));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [importId]);

  const requiredKeys = useMemo(() => fields.filter((field) => field.required).map((field) => field.key), [fields]);
  const labelOf = (key: string) => fields.find((field) => field.key === key)?.label ?? key;

  /** Ticks or unticks a column; a column with no field cannot be ticked. */
  function tick(columnIndex: number, include: boolean) {
    setChoices((current) => ({ ...current, [columnIndex]: { ...current[columnIndex], include } }));
    setError(null);
  }

  /** Chooses the field of a column. Choosing one for an unticked column ticks it. */
  function choose(columnIndex: number, value: string) {
    const field = value === NOT_MATCHED ? null : value;
    setChoices((current) => ({
      ...current,
      [columnIndex]: { field, include: field === null ? false : true },
    }));
    setError(null);
  }

  /** Back to the suggestions for this file's headers, with only the main fields ticked. */
  function reset() {
    if (!mapping) return;
    setChoices(defaultChoices(mapping.columns));
    setError(null);
  }

  /** Reloads the server's suggestions after a profile choice, so its saved columns show at once. */
  async function reloadMapping(): Promise<void> {
    setOfferProfileCreation(false);
    setNotice(null);
    const current = await readMappingImportsImportIdMappingGet({ path: { import_id: importId } });
    if (!current.data) {
      setError(errorMessage(current.error, current.response));
      return;
    }
    setMapping(current.data);
    setChoices(choicesFromColumns(current.data.columns));
  }

  /** Saves exactly the ticked columns for this file; true when nothing blocks the import. */
  async function saveChoices(): Promise<boolean> {
    setError(null);
    setNotice(null);
    setBusy(true);
    const result = await putMappingImportsImportIdMappingPut({
      path: { import_id: importId },
      body: { columns: toEntries(choices) },
    });
    setBusy(false);
    if (!result.data) {
      setError(errorMessage(result.error, result.response));
      return false;
    }
    setMapping(result.data);
    if (result.data.blocking_issues.length > 0) {
      setIssues(result.data.blocking_issues);
      return false;
    }
    return true;
  }

  /** Import: save the ticked columns, then go on to the preview (nothing is saved to leads yet). */
  async function importNow() {
    if (await saveChoices()) onDone();
  }

  /** Save as profile: save the ticked columns, then offer to store them as a profile. */
  async function saveForProfile() {
    if (await saveChoices()) setOfferProfileCreation(true);
  }

  /** Saves the table, then stores it as a profile's defaults; resolves to an error or null. */
  async function saveCurrentAs(profileId: string): Promise<string | null> {
    const result = await putMappingImportsImportIdMappingPut({
      path: { import_id: importId },
      body: { columns: toEntries(choices) },
    });
    if (!result.data) return errorMessage(result.error, result.response);
    setMapping(result.data);
    const stored = await saveAsProfileDefaultImportsImportIdMappingSaveAsDefaultPost({
      path: { import_id: importId },
      body: { source_profile_id: profileId },
    });
    if (!stored.data) return errorMessage(stored.error, stored.response);
    setNotice(`Saved as the profile default (${stored.data.columns_in_defaults} columns).`);
    return null;
  }

  if (!mapping) {
    return error ? <p role="alert">{error}</p> : <p>Loading the columns…</p>;
  }

  const repeated = duplicateTargets(choices);
  const missing = missingRequired(choices, requiredKeys);
  const notes = missingNotedFields(choices);
  const fieldOptions: SelectOption[] = [
    { value: NOT_MATCHED, label: "Not matched" },
    ...groupFields(fields).flatMap(([group, groupItems]) =>
      groupItems.map((field) => ({
        value: field.key,
        label: `${field.label}${field.required ? " (required)" : ""}`,
        group,
      })),
    ),
  ];
  const cannotImport = busy || missing.length > 0 || repeated.size > 0;

  return (
    <section aria-labelledby="mapping-title">
      <h2 id="mapping-title">Choose columns</h2>
      <ProfileBar
        importId={importId}
        suggestions={mapping.profile_suggestions}
        initialProfileId={initialProfileId}
        initialCountry={initialCountry}
        onApplied={reloadMapping}
        disabled={busy}
        addedProfile={addedProfile}
      />
      <p>
        Tick the file columns to import and check the field each one fills. Columns left unticked are
        not saved to leads and never change a lead that already exists; they stay in the raw rows.
        These choices apply to this file only.
      </p>

      {missing.length > 0 && (
        <p className="notice notice-error" role="alert">
          {missing.map(labelOf).join(" and ")} {missing.length === 1 ? "is" : "are"} required but no column is
          matched to {missing.length === 1 ? "it" : "them"}. Choose a column for{" "}
          {missing.length === 1 ? "it" : "them"} below; Import stays off until then.
        </p>
      )}
      {notes.length > 0 && (
        <p className="cell-hint" role="status">
          Not imported: {notes.map((note) => note.label).join(", ")}{" "}
          {notes.length === 1 ? "is" : "are"} not in the file or not ticked. The import can still continue.
        </p>
      )}

      <div className="table-wrap">
        <table className="data-table mapping-table">
          {/* Widths in globals.css (.mapping-table col.*): a fixed table needs a colgroup, or its
              four columns share the width equally (the cause of the wide empty Import column). */}
          <colgroup>
            <col className="col-import" />
            <col className="col-file" />
            <col />
            <col className="col-import-as" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Import</th>
              <th scope="col">File column</th>
              <th scope="col">Sample values</th>
              <th scope="col">Import as</th>
            </tr>
          </thead>
          <tbody>
            {mapping.columns.map((column) => {
              const label = column.source_header || NO_HEADER_LABEL;
              const choice = choices[column.column_index] ?? { include: false, field: null };
              const locked = choice.include && choice.field !== null && requiredKeys.includes(choice.field);
              const notMatched = choice.field === null;
              const samples = column.samples ?? [];
              return (
                <tr key={column.column_index}>
                  <td>
                    {/* The wrapper carries the tooltip: a disabled input shows none in every browser. */}
                    <div className="mapping-check" title={notMatched ? NOT_MATCHED_TOOLTIP : undefined}>
                      <input
                        type="checkbox"
                        aria-label={`Import column ${column.column_index + 1}: ${label}`}
                        checked={choice.include}
                        disabled={locked || notMatched}
                        onChange={(event) => tick(column.column_index, event.target.checked)}
                      />
                    </div>
                  </td>
                  <td>
                    {label}
                    {locked && <span className="cell-hint">Required</span>}
                  </td>
                  <td title={samples.join("\n")}>{samples.length > 0 ? samples.join(" · ") : NO_SAMPLE}</td>
                  <td>
                    <SearchableSelect
                      ariaLabel={`Import as for column ${column.column_index + 1}: ${label}`}
                      value={choice.field ?? NOT_MATCHED}
                      options={fieldOptions}
                      onChange={(value) => choose(column.column_index, value)}
                    />
                    {/* Hints are sub-labels under the select, so they wrap inside the fixed column. */}
                    {choice.include && choice.field !== null && repeated.has(choice.field) && (
                      <span className="cell-hint" role="status">
                        Another column already fills {labelOf(choice.field)}. Choose a different field or untick one.
                      </span>
                    )}
                    {notMatched && (
                      <span className="cell-hint">
                        {column.source_header ? "No matching field: choose one to import it." : "No header: choose a field to import it."}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {offerProfileCreation && (
        <CreateProfileSection
          mappedColumns={Object.values(choices).filter((choice) => choice.include && choice.field).length}
          saveCurrentAs={saveCurrentAs}
          onCreated={(profile) => setAddedProfile(profile)}
          onDismiss={() => setOfferProfileCreation(false)}
          disabled={busy}
        />
      )}

      {issues.length > 0 && (
        <div className="modal-backdrop">
          <section
            className="profile-create-section"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="mapping-issues-title"
          >
            <h3 id="mapping-issues-title">Mapping is not complete</h3>
            <ul>
              {issues.map((code) => (
                <li key={code}>{blockingIssueText(code)}</li>
              ))}
            </ul>
            <div className="form-actions">
              <button className="button" type="button" onClick={() => setIssues([])}>
                OK
              </button>
            </div>
          </section>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {/* Sticky so the buttons stay in reach below a table of 70+ rows. */}
      <div className="action-bar">
        <button className="button" type="button" disabled={cannotImport} onClick={() => void importNow()}>
          {busy ? "Saving…" : "Import"}
        </button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={reset}>
          Reset to default
        </button>
        {!offerProfileCreation && (
          <button
            className="button button-secondary"
            type="button"
            disabled={cannotImport}
            onClick={() => void saveForProfile()}
          >
            Save as profile
          </button>
        )}
        {cancel}
      </div>
    </section>
  );
}
