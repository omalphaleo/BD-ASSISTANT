/**
 * Tests for the open-tracking forwarding route (app/t/o/[file]/route.ts).
 *
 * Needed because opens are recorded only if the image request reaches the backend with its path
 * and the mail client's User-Agent intact. The backend is faked by stubbing fetch.
 *
 * @vitest-environment node
 */
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/t/o/[file]/route";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("open tracking proxy", () => {
  it("passes the path and User-Agent on and returns the image with its headers", async () => {
    // Stands in for the backend's logo response.
    const fetchFake = vi.fn().mockResolvedValue(
      new Response("png-bytes", {
        headers: { "content-type": "image/png", "cache-control": "no-store" },
      }),
    );
    vi.stubGlobal("fetch", fetchFake);
    vi.stubEnv("API_INTERNAL_URL", "http://api.internal:8000");

    const response = await GET(
      new NextRequest("https://app.example.test/t/o/abc.def.png", {
        headers: { "user-agent": "TestMail/1.0" },
      }),
    );

    const [url, init] = fetchFake.mock.calls[0];
    expect(url).toBe("http://api.internal:8000/t/o/abc.def.png");
    expect(init.headers.get("user-agent")).toBe("TestMail/1.0");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("png-bytes");
  });
});
