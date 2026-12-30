/**
 * Forwards every `/api/*` request to the backend, with the `/api` prefix removed.
 *
 * Needed so a deployment can serve the app and the API on one hostname: the session cookie is
 * host-only, so with two hostnames the Next.js server never sees it and sign-in loops. Used when
 * `NEXT_PUBLIC_API_BASE_URL` is `/api` (the Docker image's default). Holds no business rules.
 */
import type { NextRequest } from "next/server";

import { forwardToBackend } from "@/lib/backend-proxy";

const PROXY_PREFIX = "/api";

/** Sends the request to the backend path that follows the `/api` prefix. */
function forward(request: NextRequest): Promise<Response> {
  return forwardToBackend(request, request.nextUrl.pathname.slice(PROXY_PREFIX.length));
}

export {
  forward as DELETE,
  forward as GET,
  forward as HEAD,
  forward as OPTIONS,
  forward as PATCH,
  forward as POST,
  forward as PUT,
};
