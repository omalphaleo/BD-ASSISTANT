"use client";

/**
 * Entry of the import wizard: the upload step and the upload history (M2-A1, M2-A2, M2-A4 UI, T-175).
 *
 * Needed so a finished upload moves to the import's own address, /leads/import/[importId], where
 * ImportRunner shows the profile, mapping, preview and progress steps. Giving the import a URL is
 * what lets a refresh or a shared link resume it. The history table below the upload form is
 * reloaded when an upload succeeds. It holds no business rules.
 *
 * T-740: a successful upload opens that file's "Choose columns" page, /leads/import/[importId],
 * at once, using the id the upload returned (router.push, so Back returns here and nothing is
 * uploaded or opened again). The import is not started by the upload. A workbook with several
 * sheets stays here: its sheet picker asks for a sheet and its new history row is highlighted for
 * about 8 seconds (or until the next upload starts). File name links in the history work as before.
 */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import ImportHistory from "@/components/import/ImportHistory";
import UploadWizard from "@/components/import/UploadWizard";

/** How long the new history row stays highlighted. */
const HIGHLIGHT_MS = 8000;

/** Renders the upload step and the history; a finished upload opens its Choose columns page. */
export default function ImportWizard() {
  const router = useRouter();
  const [historyVersion, setHistoryVersion] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  // The new-row highlight fades after about 8 seconds.
  useEffect(() => {
    if (!highlightId) return;
    const timer = window.setTimeout(() => setHighlightId(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlightId]);

  return (
    <>
      <UploadWizard
        onUploadStart={() => setHighlightId(null)}
        onUploaded={(upload) => router.push(`/leads/import/${upload.id}`)}
        onSheetNeeded={(upload) => {
          setHistoryVersion((version) => version + 1);
          setHighlightId(upload.id);
        }}
      />
      <ImportHistory refreshKey={historyVersion} highlightId={highlightId} />
    </>
  );
}
