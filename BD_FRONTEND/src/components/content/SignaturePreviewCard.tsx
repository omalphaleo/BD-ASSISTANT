"use client";

/**
 * The read-only "Your signature preview" card of Settings > Email structures (T-742).
 *
 * Needed so a person sees the real signature their emails carry: the server builds it with the
 * same function the send and the recipient preview use, from the signed-in user's My Profile
 * (job title, department, phone) and the saved company details. The HTML is shown only inside a
 * sandboxed iframe, never injected into the page. It is read again after the company details are
 * saved and whenever the window gets focus again (for example back from My Profile).
 */
import type { SignaturePreviewResponse } from "@/lib/content/api";

/** Height of the frame; a signature is a few lines plus the logo. */
const FRAME_HEIGHT = "220px";

/** Renders the card for a loaded preview (null while the first load is under way). */
export default function SignaturePreviewCard({
  preview,
  error,
}: Readonly<{ preview: SignaturePreviewResponse | null; error: string | null }>) {
  return (
    <section className="card company-card" aria-labelledby="signature-preview-title">
      <h2 id="signature-preview-title">Your signature preview</h2>
      <p className="muted">
        How the signature of your emails looks now. Change your details in My Profile and the
        company details above.
      </p>
      {!preview && !error && <p aria-live="polite">Loading…</p>}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {preview && (
        <iframe
          title="Your signature preview"
          sandbox=""
          srcDoc={preview.html_body}
          style={{ width: "100%", height: FRAME_HEIGHT, border: 0, background: "#ffffff" }}
        />
      )}
    </section>
  );
}
