/**
 * Tests for the `/api` forwarding route (app/api/[...path]/route.ts).
 *
 * Needed because deployed sign-in depends on it: the path, cookie, body and the backend's
 * answer must pass through unchanged. The backend is faked by stubbing fetch.
 *
 * @vitest-environment node
 */
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "@/app/api/[...path]/route";

/** Stands in for the backend: records the forwarded call and returns the given answer. */
function fakeBackend(answer: Response) {
  const fetchFake = vi.fn().mockResolvedValue(answer);
  vi.stubGlobal("fetch", fetchFake);
  vi.stubEnv("API_INTERNAL_URL", "http://api.internal:8000/");
  return fetchFake;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("api proxy", () => {
  it("drops the /api prefix and passes the query, cookie and body through", async () => {
    const fetchFake = fakeBackend(Response.json({ ok: true }));
    const request = new NextRequest("https://app.example.test/api/auth/login?next=1", {
      method: "POST",
      headers: { cookie: "bd_session=abc", origin: "https://app.example.test" },
      body: "payload",
    });

    await POST(request);

    const [url, init] = fetchFake.mock.calls[0];
    expect(url).toBe("http://api.internal:8000/auth/login?next=1");
    expect(init.method).toBe("POST");
    expect(init.headers.get("cookie")).toBe("bd_session=abc");
    expect(init.headers.get("origin")).toBe("https://app.example.test");
    expect(init.headers.get("host")).toBeNull();
    expect(await new Response(init.body).text()).toBe("payload");
  });

  it("returns the backend's status and Set-Cookie header unchanged", async () => {
    fakeBackend(new Response("no", { status: 401, headers: { "set-cookie": "bd_session=x" } }));

    const response = await GET(new NextRequest("https://app.example.test/api/auth/me"));

    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBe("bd_session=x");
  });

  it("answers 503 and calls nothing when API_INTERNAL_URL is not set", async () => {
    const fetchFake = fakeBackend(Response.json({}));
    vi.stubEnv("API_INTERNAL_URL", "");

    const response = await GET(new NextRequest("https://app.example.test/api/health"));

    expect(response.status).toBe(503);
    expect(fetchFake).not.toHaveBeenCalled();
  });

  it("answers 502 without details when the backend cannot be reached", async () => {
    fakeBackend(Response.json({})).mockRejectedValue(new TypeError("secret host"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await GET(new NextRequest("https://app.example.test/api/health"));

    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("secret host");
  });
});
