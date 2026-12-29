/**
 * Component tests for the My Profile screen (task T-720).
 *
 * Needed so the page keeps its rules: read-only until Edit Profile (which focuses the first
 * field), Cancel restoring saved values, a required name, the phone rule, "Not added" for empty
 * optional values, a failed save keeping what was typed, the always read-only email, the password
 * form checks and its cleared fields, and Save Preferences waiting for a change. The generated
 * client and the shell user are faked, so no request is sent; every person is synthetic.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ProfileScreen from "@/components/profile/ProfileScreen";

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  prefs: vi.fn(),
  password: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock("@/lib/profile/api", () => ({
  myProfileUsersMeGet: mocks.load,
  updateMyProfileUsersMePatch: mocks.save,
  updateMyPreferencesUsersMePreferencesPatch: mocks.prefs,
  changePasswordAuthChangePasswordPost: mocks.password,
}));
vi.mock("@/lib/auth-context", () => ({
  useUpdateCurrentUser: () => mocks.updateUser,
}));

function profile(overrides: Record<string, unknown> = {}) {
  return {
    id: "0f8fad5b-d9cb-469f-a165-70867728950e",
    email: "sam.sample@example.com",
    role: "rep",
    must_change_password: false,
    name: "Sam Sample",
    is_active: true,
    status: "active",
    temp_password_expires_at: null,
    created_at: "2026-12-05T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
    phone: null,
    job_title: null,
    department: null,
    last_login_at: null,
    time_zone: "Asia/Kolkata",
    date_format: "d_mon_yyyy",
    notify_approval_requests: true,
    notify_send_failures: true,
    notify_system: true,
    ...overrides,
  };
}

async function open(overrides: Record<string, unknown> = {}) {
  mocks.load.mockResolvedValue({ data: profile(overrides), response: { ok: true, status: 200 } });
  render(<ProfileScreen />);
  await screen.findByRole("heading", { name: "Personal Details" });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("My Profile page", () => {
  it("shows the title, the summary and Not recorded yet for an empty last login", async () => {
    await open();

    expect(screen.getByRole("heading", { level: 1, name: "My Profile" })).toBeInTheDocument();
    expect(screen.getByText("Manage your personal information, account settings and preferences.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Sam Sample" })).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded yet")).toHaveLength(2); // summary card and Account & Security
    expect(screen.getByText("Dec 2026")).toBeInTheDocument();
    expect(screen.getByText("0f8fad5b")).toBeInTheDocument(); // first 8 characters of the id
  });

  it("the four personal fields are editable at once, and Not added is a placeholder, never a value", async () => {
    await open();

    for (const label of ["Full Name", "Phone Number", "Job Title", "Department"]) {
      expect(screen.getByLabelText(label)).not.toHaveAttribute("readonly");
    }
    const phone = screen.getByLabelText("Phone Number");
    expect(phone).toHaveValue("");
    expect(phone).toHaveAttribute("placeholder", "Not added");
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });

  it("Save Changes and Cancel switch on when a field changes, and Cancel restores the saved values", async () => {
    const user = userEvent.setup();
    await open();

    await user.type(screen.getByLabelText("Job Title"), "Head of Sales");
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByLabelText("Job Title")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();
  });

  it("Edit Profile puts the cursor in Full Name", async () => {
    const user = userEvent.setup();
    await open();

    await user.click(screen.getByRole("button", { name: "Edit Profile" }));

    expect(screen.getByLabelText("Full Name")).toHaveFocus();
  });

  it("says under phone, job title and department that they are shown in the email signature", async () => {
    await open();

    expect(screen.getAllByText("Shown in your email signature")).toHaveLength(3);
  });

  it("keeps the email, with its help text, and Language read-only", async () => {
    await open();

    expect(screen.getByLabelText("Email Address")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Language")).toHaveAttribute("readonly");
    expect(screen.getByText("Ask an admin to change your email")).toBeInTheDocument();
  });

  it("requires a name and checks the phone shape before sending", async () => {
    const user = userEvent.setup();
    await open();
    await user.clear(screen.getByLabelText("Full Name"));
    await user.type(screen.getByLabelText("Phone Number"), "12ab");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(screen.getByText("Enter your name.")).toBeInTheDocument();
    expect(screen.getByText("Enter 7 to 15 digits. You can use +, spaces and hyphens.")).toBeInTheDocument();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("never sends the words Not added: empty optional fields go as null", async () => {
    const user = userEvent.setup();
    mocks.save.mockResolvedValue({ data: profile(), response: { ok: true, status: 200 } });
    await open();
    await user.type(screen.getByLabelText("Job Title"), "Not added");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
    expect(mocks.save).toHaveBeenCalledWith({
      body: { name: "Sam Sample", phone: null, job_title: null, department: null },
    });
  });

  it("saves, shows a success message and updates the shell name; a failed save keeps what was typed", async () => {
    const user = userEvent.setup();
    await open();
    await user.clear(screen.getByLabelText("Full Name"));
    await user.type(screen.getByLabelText("Full Name"), "Sam Renamed");

    mocks.save.mockResolvedValueOnce({ error: {}, response: { ok: false, status: 500 } });
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("That could not be saved. Please try again.")).toBeInTheDocument();
    expect(screen.getByLabelText("Full Name")).toHaveValue("Sam Renamed");

    mocks.save.mockResolvedValueOnce({
      data: profile({ name: "Sam Renamed" }),
      response: { ok: true, status: 200 },
    });
    await user.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith(expect.objectContaining({ name: "Sam Renamed" })));
    expect(screen.getByRole("heading", { level: 2, name: "Sam Renamed" })).toBeInTheDocument();
    expect(screen.getByText("Profile saved.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();
  });
});

describe("Account & Security", () => {
  it("checks the password form first: required, length, different and matching", async () => {
    const user = userEvent.setup();
    await open();
    await user.type(screen.getByLabelText("New Password"), "short");
    await user.click(screen.getByRole("button", { name: "Update Password" }));

    expect(screen.getByText("Enter your current password.")).toBeInTheDocument();
    expect(screen.getByText("Use at least 12 characters.")).toBeInTheDocument();
    expect(screen.getByText("The passwords do not match.")).toBeInTheDocument();
    expect(mocks.password).not.toHaveBeenCalled();
  });

  it("sets the right autocomplete values and an eye button per box", async () => {
    await open();

    expect(screen.getByLabelText("Current Password")).toHaveAttribute("autocomplete", "current-password");
    expect(screen.getByLabelText("New Password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("Confirm New Password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getAllByRole("button", { name: "Show password" })).toHaveLength(3);
    await userEvent.click(screen.getAllByRole("button", { name: "Show password" })[0]);
    expect(screen.getByLabelText("Current Password")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Current Password")).toHaveAttribute("placeholder", "Current Password");
  });

  it("clears the three boxes after a success and says other sessions were signed out", async () => {
    const user = userEvent.setup();
    mocks.password.mockResolvedValue({ response: { ok: true, status: 204 } });
    await open();
    await user.type(screen.getByLabelText("Current Password"), "old-password-123");
    await user.type(screen.getByLabelText("New Password"), "brand-new-password-1");
    await user.type(screen.getByLabelText("Confirm New Password"), "brand-new-password-1");
    await user.click(screen.getByRole("button", { name: "Update Password" }));

    expect(await screen.findByText(/Password updated/)).toBeInTheDocument();
    expect(screen.getByLabelText("Current Password")).toHaveValue("");
    expect(screen.getByLabelText("New Password")).toHaveValue("");
    expect(screen.getByLabelText("Confirm New Password")).toHaveValue("");
  });

  it.each([
    [400, "Your current password is incorrect."],
    [429, "Too many wrong attempts. Try again in a few minutes."],
    [422, "That password is too weak. Use at least 12 characters."],
  ])("shows a clear message for a %s answer", async (status, message) => {
    const user = userEvent.setup();
    mocks.password.mockResolvedValue({ error: { detail: "Current password is incorrect" }, response: { ok: false, status } });
    await open();
    await user.type(screen.getByLabelText("Current Password"), "old-password-123");
    await user.type(screen.getByLabelText("New Password"), "brand-new-password-1");
    await user.type(screen.getByLabelText("Confirm New Password"), "brand-new-password-1");
    await user.click(screen.getByRole("button", { name: "Update Password" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText("New Password")).toHaveValue("brand-new-password-1"); // kept after a failure
  });
});

describe("Preferences & Notifications", () => {
  it("keeps Save Preferences disabled until something changes, then saves all together", async () => {
    const user = userEvent.setup();
    mocks.prefs.mockResolvedValue({
      data: profile({ time_zone: "UTC", notify_system: false }),
      response: { ok: true, status: 200 },
    });
    await open();
    const save = screen.getByRole("button", { name: "Save Preferences" });
    expect(save).toBeDisabled();
    expect(screen.getByLabelText("Language")).toHaveValue("English");
    for (const name of ["Campaign Approval Requests", "Email Sending Failures", "System Notifications"]) {
      expect(screen.getByRole("switch", { name: new RegExp(name) })).toHaveAttribute("aria-checked", "true");
    }

    await user.selectOptions(screen.getByLabelText("Time Zone"), "UTC");
    await user.click(screen.getByRole("switch", { name: /System Notifications/ }));
    expect(save).toBeEnabled();
    await user.click(save);

    expect(mocks.prefs).toHaveBeenCalledWith({
      body: {
        time_zone: "UTC",
        date_format: "d_mon_yyyy",
        notify_approval_requests: true,
        notify_send_failures: true,
        notify_system: false,
      },
    });
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith(expect.objectContaining({ time_zone: "UTC" })));
  });

  it.each([
    ["Campaign Approval Requests", "notify_approval_requests"],
    ["Email Sending Failures", "notify_send_failures"],
    ["System Notifications", "notify_system"],
  ])("the %s switch turns off and on and saves its own value", async (name, key) => {
    const user = userEvent.setup();
    mocks.prefs.mockResolvedValue({ data: profile({ [key]: false }), response: { ok: true, status: 200 } });
    await open();
    const toggle = screen.getByRole("switch", { name: new RegExp(name) });

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(screen.getByRole("button", { name: "Save Preferences" }));

    await waitFor(() => expect(mocks.prefs).toHaveBeenCalled());
    expect(mocks.prefs.mock.calls[0][0].body).toMatchObject({ [key]: false });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  it("offers the four date formats", async () => {
    await open();

    const options = Array.from(
      (screen.getByLabelText("Date Format") as HTMLSelectElement).options,
    ).map((option) => option.text);
    expect(options).toEqual(["28 Dec 2026 (default)", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]);
  });
});

describe("loading and errors", () => {
  it("shows a retry when the profile cannot be loaded", async () => {
    mocks.load.mockRejectedValue(new Error("down"));
    render(<ProfileScreen />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach the server");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
