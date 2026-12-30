/**
 * Sends one incoming request to the backend and returns its answer unchanged.
 *
 * Needed because a deployment exposes only the frontend: the `/api/*` route and the email
 * open-tracking route both forward through here. Server-side only; holds no business rules.
 */
import type { NextRequest } from "next/server";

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

/**
 * Forwards the request to `API_INTERNAL_URL` + `path`, keeping the query, headers and body.
 *
 * Returns 503 when the address is not configured and 502 when the backend cannot be reached.
 */
export async function forwardToBackend(request: NextRequest, path: string): Promise<Response> {
  // Read per request, not at build time: the host supplies it only to the running container.
  const backendUrl = process.env.API_INTERNAL_URL?.replace(/\/+$/, "");
  if (!backendUrl) {
    return Response.json({ detail: "API_INTERNAL_URL is not set" }, { status: 503 });
  }

  const headers = new Headers(request.headers);
  CONNECTION_HEADERS.forEach((name) => headers.delete(name));
  // fetch would decompress the answer but keep its Content-Encoding header, so ask for none.
  headers.set("accept-encoding", "identity");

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
