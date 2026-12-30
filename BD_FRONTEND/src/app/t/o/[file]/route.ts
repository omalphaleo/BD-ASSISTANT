/**
 * Forwards the email open-tracking image, `/t/o/<token>.png`, to the backend (T-629).
 *
 * Needed because a recipient's mail client can only reach the frontend's hostname, while the
 * backend is what records the open and serves the logo. No sign-in: the signed token in the
 * address is what the backend checks. The path is passed on unchanged.
 */
import type { NextRequest } from "next/server";

import { forwardToBackend } from "@/lib/backend-proxy";

/** Returns the backend's image; the mail client's User-Agent header goes with the request. */
export function GET(request: NextRequest): Promise<Response> {
  return forwardToBackend(request, request.nextUrl.pathname);
}
