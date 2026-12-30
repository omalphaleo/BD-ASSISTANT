/**
 * Forwards every `/api/*` request to the backend, with the `/api` prefix removed.
 *
 * Needed so a deployment can serve the app and the API on one hostname: the session cookie is
 * host-only, so with two hostnames the Next.js server never sees it and sign-in loops. Used when
 * `NEXT_PUBLIC_API_BASE_URL` is `/api` (the Docker image's default). Holds no business rules.
 */
import type { NextRequest } from "next/server";

const PROXY_PREFIX = "/api";

// Headers that describe one network connection and must not be copied to the next one.
const CONNECTION_HEADERS = [
  "connection",
  "expect",
  "host",
  "keep-alive",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

/** Sends the request to `API_INTERNAL_URL` and returns the backend's answer unchanged. */
async function forward(request: NextRequest): Promise<Response> {
  // Read per request, not at build time: the host supplies it only to the running container.
  const backendUrl = process.env.API_INTERNAL_URL?.replace(/\/+$/, "");
  if (!backendUrl) {
    return Response.json({ detail: "API_INTERNAL_URL is not set" }, { status: 503 });
  }

  const headers = new Headers(request.headers);
  CONNECTION_HEADERS.forEach((name) => headers.delete(name));
  // fetch would decompress the answer but keep its Content-Encoding header, so ask for none.
  headers.set("accept-encoding", "identity");

  const path = request.nextUrl.pathname.slice(PROXY_PREFIX.length);
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    body: request.body,
    duplex: "half", // required by fetch to stream a request body (file uploads)
    redirect: "manual", // redirects (Microsoft sign-in) are for the browser to follow
    cache: "no-store",
  };

  let answer: Response;
  try {
    answer = await fetch(`${backendUrl}${path}${request.nextUrl.search}`, init);
  } catch (error) {
    // Only the error name: the message can carry the URL, and the URL can carry lead data.
    console.error("api proxy: backend unreachable", error instanceof Error ? error.name : "");
    return Response.json({ detail: "The API cannot be reached" }, { status: 502 });
  }
  return new Response(answer.body, { status: answer.status, headers: answer.headers });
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
