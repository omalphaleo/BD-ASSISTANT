/**
 * Tests for the server-side entry redirects: "/", the login page and the change-password page (T-768).
 *
 * Needed so every way into the app lands on the Dashboard (never Leads), a signed-out visitor
 * lands on login, and a pending password change is still handled first. The session lookup and
 * Next's redirect() are faked; redirect() normally throws, so the fake records the target.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import ChangePasswordPage from "@/app/change-password/page";
import HomePage from "@/app/page";
import LoginPage from "@/app/login/page";
import { DEFAULT_PAGE } from "@/lib/default-page";

const { redirectMock, sessionMock } = vi.hoisted(() => ({ redirectMock: vi.fn(), sessionMock: vi.fn() }));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("@/lib/auth-server", () => ({ getSessionState: sessionMock }));
// The pages render these only when they do not redirect; plain stand-ins keep the test small.
vi.mock("@/components/LoginForm", () => ({ default: () => null }));
vi.mock("@/components/ChangePasswordForm", () => ({ default: () => null }));
vi.mock("@/components/login/LoginShell", () => ({ default: () => null }));

const signedIn = (mustChange: boolean) => ({
  status: "signed-in",
  user: { id: "1", email: "someone@example.test", role: "rep", must_change_password: mustChange },
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe("the default page", () => {
  it("is the Dashboard", () => {
    expect(DEFAULT_PAGE).toBe("/dashboard");
  });
});

describe('"/"', () => {
  it("signed in: opens the Dashboard", async () => {
    sessionMock.mockResolvedValue(signedIn(false));
    await HomePage();
    expect(redirectMock).toHaveBeenCalledWith("/dashboard");
  });

  it("signed out: opens login", async () => {
    sessionMock.mockResolvedValue({ status: "signed-out" });
    await HomePage();
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });
});

describe("the login page", () => {
  it("already signed in: opens the Dashboard", async () => {
    sessionMock.mockResolvedValue(signedIn(false));
    await LoginPage();
    expect(redirectMock).toHaveBeenCalledWith("/dashboard");
  });

  it("signed in with a pending password change: change password comes first", async () => {
    sessionMock.mockResolvedValue(signedIn(true));
    await LoginPage();
    expect(redirectMock).toHaveBeenCalledWith("/change-password");
  });

  it("signed out: shows the form and does not redirect", async () => {
    sessionMock.mockResolvedValue({ status: "signed-out" });
    await LoginPage();
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe("the change-password page", () => {
  it("nothing pending: opens the Dashboard", async () => {
    sessionMock.mockResolvedValue(signedIn(false));
    await ChangePasswordPage();
    expect(redirectMock).toHaveBeenCalledWith("/dashboard");
  });

  it("signed out: opens login", async () => {
    sessionMock.mockResolvedValue({ status: "signed-out" });
    await ChangePasswordPage();
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });

  it("password change pending: shows the form and does not redirect", async () => {
    sessionMock.mockResolvedValue(signedIn(true));
    await ChangePasswordPage();
    expect(redirectMock).not.toHaveBeenCalled();
  });
});
